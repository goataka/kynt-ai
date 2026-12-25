import { isPrivilegedEmployee } from "../domain/privileged-employee";
import { Role } from "../domain/role";
import { RecordedFailure, storageFullNextStep } from "../data/collection-store";
import { toBusinessDate, toBusinessTime } from "../domain/business-date";
import { loginLockedUntil, loginLockMinutes } from "../domain/login-lock";
import type { Credential } from "../domain/credential";
import {
  hasRetiredBy,
  type Employee,
  type EmployeeId,
} from "../domain/employee";
import { defaultWorkStyles } from "../domain/work-style";
import { actorOf } from "./actor";
import { recordAudit, recordAuditIfRoom } from "./audit";
import { withField } from "./input-field";
import type { Dependencies } from "./dependencies";

/**
 * ログインの失敗。失敗したことは監査ログに残すので、書き込みを戻さない失敗にする。受け入れ基準 AC-J04
 * 保存の容量がいっぱいで残せなかった時は、そのことも出す。AC-K14
 */
export class LoginFailedError extends RecordedFailure {
  constructor(recorded = true) {
    super(
      recorded
        ? "従業員番号かパスワードが違います。"
        : "従業員番号かパスワードが違います。保存の容量がいっぱいのため、ログインの失敗の記録は残せませんでした。",
    );
  }
}

/** ログインの失敗が続いて、その番号のログインを止めている時のエラー。要件 K-29、AC-K64 */
export class LoginLockedError extends Error {
  constructor(until: string) {
    super(
      `ログインの失敗が続いたため、この番号のログインを${loginLockMinutes}分止めています。${toBusinessTime(until)}より後にもう一度試すか、システム管理者に仮のパスワードの発行を頼んでください。`,
    );
  }
}

/** 保存の容量がいっぱいで、ログインの記録を残せなかった時の知らせ。ログインはできている。AC-K14 */
export const loginUnrecordedMessage = `保存の容量がいっぱいのため、ログインの記録を残せませんでした。ログインはできています。${storageFullNextStep()}`;

/** 保存の容量がいっぱいで、ログアウトの記録を残せなかった時の知らせ。ログアウトはできている。AC-K14 */
export const logoutUnrecordedMessage = `保存の容量がいっぱいのため、ログアウトの記録を残せませんでした。ログアウトはできています。${storageFullNextStep()}`;

export type LoginResult = Readonly<{
  employee: Employee;
  /** 監査ログに残せたか。保存の容量がいっぱいの時は false で、ログインは通す。AC-K14 */
  recorded: boolean;
  /** この端末でログインしたままにする時の中身。選ばなかった時と、選べない人の時は無い。AC-K78 */
  remembered?: RememberedLogin | undefined;
}>;

/**
 * この端末でログインしたままにする時に、端末に残す中身。従業員番号のほかは、秘密を含まない
 * - credentialChangedAt：残した時のパスワードの変更の日時。変わったら（変更、再発行）切る
 * - expiresAt、lastActiveAt：残す期限と、最後に操作した時（どちらもミリ秒）
 */
export type RememberedLogin = Readonly<{
  credentialChangedAt: string;
  expiresAt: number;
  lastActiveAt: number;
}>;

/**
 * 端末に残したログインで開いた時に、監査ログに残す。内部監査で、残したログインの使われ方を追えるように（AC-K78）
 * 保存の容量がいっぱいで残せない時も、開くのは止めない
 */
export function recordRememberedLoginResumed(
  dependencies: Dependencies,
  employeeId: EmployeeId,
) {
  return recordAuditIfRoom(dependencies, {
    actorId: employeeId,
    action: "login",
    targetId: employeeId,
    detail: "端末に残したログインで開いた",
  });
}

/** ログインしたままにできる長さ */
export const rememberedLoginDays = 30;

/**
 * この端末でログインしたままにできる人か。従業員の役割だけで、上長、代理承認者でない人だけ
 * 管理者、人事・労務、上長などはほかの人のデータの変更や承認ができ、端末に残ったログインを使われた時の影響が大きいため（AC-K78）
 */
export function canStayLoggedIn(
  dependencies: Dependencies,
  employeeId: EmployeeId,
) {
  return !isPrivilegedEmployee(
    dependencies.repositories.employees.list(),
    employeeId,
  );
}

/**
 * 端末に残したログインを、開いた時に使ってよいかを確かめる。使えない時は理由を返す（AC-K78）
 * - idle：会社が決めた自動ログアウトの時間より長く、操作が無かった
 * - ended：期限が過ぎた。パスワードが変わった。退職した。上長や管理などの役割が付いた
 */
export function rememberedLoginProblemOf(
  dependencies: Dependencies,
  employeeId: EmployeeId,
  remembered: RememberedLogin,
): "idle" | "ended" | undefined {
  const now = dependencies.now().getTime();
  const credential = dependencies.repositories.credentials.find(employeeId);
  if (
    now > remembered.expiresAt ||
    credential?.changedAt !== remembered.credentialChangedAt ||
    !canStayLoggedIn(dependencies, employeeId)
  )
    return "ended";
  const minutes = dependencies.repositories.settings.get().autoLogoutMinutes;
  if (minutes !== undefined && now - remembered.lastActiveAt > minutes * 60_000)
    return "idle";
  return undefined;
}

export class PasswordRuleError extends Error {}

/** パスワードの長さの下限 */
export const minimumPasswordLength = 8;
const iterations = 100_000;
const saltBytes = 16;

const toHex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

const fromHex = (hex: string) =>
  Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));

async function hashPassword(password: string, salt: string, rounds: number) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: fromHex(salt),
      iterations: rounds,
    },
    key,
    256,
  );
  return toHex(new Uint8Array(bits));
}

/** 番号が無い時に計算する、ダミーのハッシュの塩。値に意味は無い */
const dummySalt = "00".repeat(saltBytes);

/**
 * パスワードが発行されていない人は、ログインできない
 * 番号の有無を応答の速さで推測されないよう、記録が無い時もダミーのハッシュを1回計算する
 */
async function matches(credential: Credential | undefined, password: string) {
  if (!credential) {
    await hashPassword(password, dummySalt, iterations);
    return false;
  }
  const hash = await hashPassword(
    password,
    credential.salt,
    credential.iterations,
  );
  return hash === credential.hash;
}

/** ログインに失敗した時に監査ログに残す番号の長さの上限 */
export const maxLoggedLoginIdLength = 32;

/**
 * ログインに失敗した時に入れられた番号を、監査ログに残せる形にする
 * 英数字とハイフンだけを残し、ほかの文字は ? にして、32文字までにする
 * 長い文字や式に使う文字を、そのまま監査ログとCSVに入れないため
 */
export function loggableLoginId(employeeId: string) {
  const cut = employeeId.slice(0, maxLoggedLoginIdLength);
  const safe = cut.replace(/[^A-Za-z0-9-]/g, "?");
  return safe === "" ? "?" : safe;
}

/**
 * 番号とパスワードを確かめ、ログインした従業員を返す。成功も失敗も監査ログに残す
 * 退職日を過ぎた人はログインできない。入社日の前はログインできる（準備のため）
 * 保存の容量がいっぱいで監査ログを残せない時もログインは通し、残せなかったことを返す。AC-K14
 */
export async function login(
  dependencies: Dependencies,
  employeeId: EmployeeId,
  password: string,
  remember = false,
): Promise<LoginResult> {
  const { employees, credentials } = dependencies.repositories;
  const employee = employees.list().find(({ id }) => id === employeeId);
  const today = toBusinessDate(dependencies.now());
  const retired = employee !== undefined && hasRetiredBy(employee, today);
  // 番号が無い時、退職した時も、ハッシュを1回計算してから断る
  const credential =
    employee !== undefined && !retired
      ? credentials.find(employeeId)
      : undefined;
  // 番号がある人はその番号を、無い時は入れられた番号を絞って残す
  const loggedId = employee ? employee.id : loggableLoginId(employeeId);
  // 失敗が続いた番号は、正しいパスワードでも一時的に止める。止めた試みも監査ログに残す。AC-K64
  const lockedUntil = loginLockedUntil(
    dependencies.repositories.auditLogs.list(),
    loggedId,
    dependencies.now(),
    credential?.changedAt,
  );
  if (lockedUntil !== undefined) {
    recordAuditIfRoom(dependencies, {
      actorId: loggedId,
      action: "loginLocked",
      targetId: loggedId,
      detail: `${lockedUntil}まで`,
    });
    throw new LoginLockedError(lockedUntil);
  }
  const ok = (await matches(credential, password)) && employee !== undefined;
  const remembered =
    ok && remember && credential && canStayLoggedIn(dependencies, employeeId)
      ? {
          credentialChangedAt: credential.changedAt,
          expiresAt:
            dependencies.now().getTime() + rememberedLoginDays * 86_400_000,
          lastActiveAt: dependencies.now().getTime(),
        }
      : undefined;
  const recorded = recordAuditIfRoom(dependencies, {
    actorId: loggedId,
    action: ok ? "login" : "loginFailed",
    targetId: loggedId,
    detail: remembered ? "この端末でログインしたままにする" : "",
  });
  if (!ok || !employee) throw new LoginFailedError(recorded);
  return { employee, recorded, remembered };
}

/**
 * データを丸ごと置き換える前の、2人目のシステム管理者の確かめ。要件 K-30、AC-K65
 * 確かめる人は、操作する人と違う、退職していないシステム管理者。パスワードが合わない時はログインの失敗と同じく残し、続いた時は一時的に止める
 */
export type SecondAdminConfirmation = Readonly<{
  actorId: EmployeeId;
  confirmerId: EmployeeId;
}>;

const issuedConfirmations = new WeakSet<SecondAdminConfirmation>();

/** 確かめを済ませた印か。この関数で作った印だけを通し、1回使うと消す（使い回しを止める） */
export function consumeConfirmation(
  confirmation: SecondAdminConfirmation | undefined,
  actorId: EmployeeId,
) {
  if (
    confirmation === undefined ||
    !issuedConfirmations.has(confirmation) ||
    confirmation.actorId !== actorId
  ) {
    return false;
  }
  issuedConfirmations.delete(confirmation);
  return true;
}

/** 操作する人のほかに、確かめられるシステム管理者がいるか */
export function otherAdminsOf(
  dependencies: Dependencies,
  actorId: EmployeeId,
): readonly Employee[] {
  const today = toBusinessDate(dependencies.now());
  return dependencies.repositories.employees
    .list()
    .filter(
      (e) =>
        e.id !== actorId &&
        e.roles.includes("admin") &&
        !hasRetiredBy(e, today),
    );
}

/** 2人目の確かめの失敗。失敗は監査ログに残すので、書き込みを戻さない失敗にする */
export class SecondAdminError extends RecordedFailure {}

export async function confirmBySecondAdmin(
  dependencies: Dependencies,
  actorId: EmployeeId,
  confirmerId: EmployeeId,
  password: string,
): Promise<SecondAdminConfirmation> {
  const confirmer = otherAdminsOf(dependencies, actorId).find(
    ({ id }) => id === confirmerId,
  );
  const credential =
    confirmer === undefined
      ? undefined
      : dependencies.repositories.credentials.find(confirmerId);
  const loggedId = confirmer ? confirmer.id : loggableLoginId(confirmerId);
  const lockedUntil = loginLockedUntil(
    dependencies.repositories.auditLogs.list(),
    loggedId,
    dependencies.now(),
    credential?.changedAt,
  );
  if (lockedUntil !== undefined) {
    throw new LoginLockedError(lockedUntil);
  }
  const ok = (await matches(credential, password)) && confirmer !== undefined;
  // 失敗は確かめる人の番号に残し、ログインの失敗と合わせて数えて止める。AC-K64
  recordAudit(dependencies, {
    actorId,
    action: ok ? "secondAdminConfirmed" : "loginFailed",
    targetId: loggedId,
    detail: ok ? "データの置き換えの確かめ" : "データの置き換えの確かめの失敗",
  });
  if (!ok) {
    throw new SecondAdminError(
      "ほかのシステム管理者の番号かパスワードが違います。操作するあなたとは別の、システム管理者の番号を入れてください。",
    );
  }
  const confirmation = { actorId, confirmerId: loggedId };
  issuedConfirmations.add(confirmation);
  return confirmation;
}

/**
 * ログアウトを監査ログに残す。保存の容量がいっぱいで残せない時は false を返す。AC-K14
 * idleMinutes は、操作が無いまま自動でログアウトした時の分。監査ログの説明に残す。AC-K66
 */
export function logout(
  dependencies: Dependencies,
  employeeId: EmployeeId,
  idleMinutes?: number,
) {
  return recordAuditIfRoom(dependencies, {
    actorId: employeeId,
    action: "logout",
    targetId: employeeId,
    detail:
      idleMinutes === undefined
        ? ""
        : `操作が無いまま${idleMinutes}分たったので、自動でログアウトした`,
  });
}

/** 自動でログアウトした時に、次にログインの画面を開いた人に出す知らせ。AC-K66 */
export const autoLogoutMessage = (minutes: number) =>
  `操作が無いまま${minutes}分たったので、自動でログアウトしました。使う人はログインしてください。`;

/** パスワードの長さを確かめる。field は、誤りを付ける入力の項目 */
function checkLength(password: string, field: string) {
  if (password.length < minimumPasswordLength) {
    throw withField(
      new PasswordRuleError(
        `パスワードは${minimumPasswordLength}文字以上にしてください。`,
      ),
      field,
    );
  }
}

/** パスワードのハッシュを作る。平文は返さず、保存もしない */
export async function createCredential(
  employeeId: EmployeeId,
  password: string,
  changedAt: string,
  mustChange = false,
  issuedByHr = false,
): Promise<Credential> {
  const salt = toHex(crypto.getRandomValues(new Uint8Array(saltBytes)));
  return {
    id: employeeId,
    salt,
    hash: await hashPassword(password, salt, iterations),
    iterations,
    changedAt,
    // 仮のパスワードの時だけ印を付ける。本人が決めたものには付けない
    ...(mustChange ? { mustChange: true } : {}),
    ...(issuedByHr ? { issuedByHr: true as const } : {}),
  };
}

/** 発行された仮のパスワードのままで、本人が自分のパスワードに変える必要があるか。AC-K34 */
export function mustChangePassword(
  dependencies: Dependencies,
  employeeId: EmployeeId,
) {
  return (
    dependencies.repositories.credentials.find(employeeId)?.mustChange === true
  );
}

async function savePassword(
  dependencies: Dependencies,
  actorId: EmployeeId,
  employeeId: EmployeeId,
  password: string,
  action: string,
  mustChange = false,
  // 人事・労務が発行した印。決めない時は今の印を引き継ぐ（本人が変えても残す。AC-K75）
  issuedByHr: boolean | undefined = undefined,
) {
  const { credentials } = dependencies.repositories;
  credentials.save(
    await createCredential(
      employeeId,
      password,
      dependencies.now().toISOString(),
      mustChange,
      issuedByHr ?? credentials.find(employeeId)?.issuedByHr === true,
    ),
  );
  recordAudit(dependencies, {
    actorId,
    action,
    targetId: employeeId,
    detail: "",
  });
}

/** 本人が、今のパスワードを確かめてから新しいパスワードに変える */
export async function changePassword(
  dependencies: Dependencies,
  employeeId: EmployeeId,
  current: string,
  next: string,
) {
  const { credentials } = dependencies.repositories;
  if (!(await matches(credentials.find(employeeId), current))) {
    throw withField(
      new PasswordRuleError("今のパスワードが違います。"),
      "current",
    );
  }
  checkLength(next, "next");
  if (next === current) {
    throw withField(
      new PasswordRuleError(
        "新しいパスワードは、今のパスワードと違うものにしてください。",
      ),
      "next",
    );
  }
  await savePassword(
    dependencies,
    employeeId,
    employeeId,
    next,
    "passwordChanged",
  );
}

/**
 * 人事・労務が仮のパスワードを発行できる相手か。新しく入った人を登録した人事・労務が、システム管理者を待たずに使い始めてもらうため（PURE P-10、AC-K75）
 * なりすましを防ぐため、次の両方を満たす人だけにする
 * - まだパスワードが一度も発行されていない人。まだログインしたことがなく、その人の名前で残った記録が無い。パスワードを忘れた人の再設定は、システム管理者だけが行う
 * - 従業員の役割だけを持ち、誰の上長でも代理承認者でもない人。発行したパスワードで、上長として申請や月の確定を承認したり、人事・労務やシステム管理者の権限を使ったりできないようにする
 * 自分の分は発行できない。それ以外は、今までどおりシステム管理者が発行する
 */
export function canHrIssuePasswordFor(
  dependencies: Dependencies,
  actorId: EmployeeId,
  employeeId: EmployeeId,
) {
  const { employees, credentials } = dependencies.repositories;
  const list = employees.list();
  const target = list.find(({ id }) => id === employeeId);
  return (
    target !== undefined &&
    employeeId !== actorId &&
    credentials.find(employeeId) === undefined &&
    !isPrivilegedEmployee(list, employeeId)
  );
}

/**
 * システム管理者が、従業員のパスワードを発行または再設定する。人事・労務は、canHrIssuePasswordFor に当たる人にだけ発行できる
 * 発行したものは仮のパスワードとし、本人が次のログインで自分のパスワードに変える。AC-K34、AC-K75
 */
export async function resetPassword(
  dependencies: Dependencies,
  adminId: EmployeeId,
  employeeId: EmployeeId,
  password: string,
) {
  const employees = dependencies.repositories.employees.list();
  const admin = actorOf(dependencies, adminId, "パスワードを再設定");
  if (!admin.roles.includes(Role.admin) && !admin.roles.includes(Role.hr)) {
    throw new PasswordRuleError(
      "パスワードの再設定はシステム管理者だけができます。",
    );
  }
  if (!employees.some(({ id }) => id === employeeId)) {
    throw new PasswordRuleError("その番号の従業員はいません。");
  }
  if (
    !admin.roles.includes(Role.admin) &&
    !(
      admin.roles.includes(Role.hr) &&
      canHrIssuePasswordFor(dependencies, adminId, employeeId)
    )
  ) {
    throw new PasswordRuleError(
      "人事・労務が発行できるのは、まだパスワードの無い、従業員の役割だけの人（上長と代理承認者を除く）です。この人の発行と再設定は、システム管理者に頼んでください。",
    );
  }
  checkLength(password, "password");
  await savePassword(
    dependencies,
    adminId,
    employeeId,
    password,
    "passwordReset",
    true,
    // システム管理者が発行し直すと、人事・労務が発行した印は外れる
    !admin.roles.includes(Role.admin),
  );
}

export type FirstAdmin = Readonly<{
  /** 会社の名前。画面の上に出す。AC-K33 */
  companyName: string;
  id: EmployeeId;
  name: string;
  password: string;
}>;

/**
 * 自社で始める時に、会社の名前と最初のシステム管理者を登録する。従業員が1人もいない時だけ使える。AC-K01、AC-K33
 * 所属は空。勤務形態が1つも無ければ、よく使う勤務形態を入れ、管理者は固定時間にする
 */
export async function createFirstAdmin(
  dependencies: Dependencies,
  admin: FirstAdmin,
) {
  const { employees, credentials } = dependencies.repositories;
  if (employees.list().length > 0) {
    throw new PasswordRuleError("従業員がいる時は、最初の管理者は作れません。");
  }
  const companyName = admin.companyName.trim();
  if (companyName === "") {
    throw withField(
      new PasswordRuleError("会社の名前を入れてください。"),
      "companyName",
    );
  }
  const id = admin.id.trim();
  const name = admin.name.trim();
  if (id === "" || name === "") {
    throw withField(
      new PasswordRuleError("番号と氏名を入れてください。"),
      id === "" ? "id" : "name",
    );
  }
  checkLength(admin.password, "password");
  const now = dependencies.now();
  const today = toBusinessDate(now);
  const { workStyles } = dependencies.repositories;
  if (workStyles.list().length === 0) {
    defaultWorkStyles.forEach((style) => workStyles.save(style));
  }
  employees.save({
    id,
    name,
    department: "",
    managerId: undefined,
    delegateId: undefined,
    roles: ["employee", "admin"],
    hireDate: today,
    workStyleId: workStyles.list()[0]?.id ?? "",
  });
  dependencies.repositories.settings.save({
    ...dependencies.repositories.settings.get(),
    companyName,
    startedOn: today,
  });
  credentials.save(
    await createCredential(id, admin.password, now.toISOString()),
  );
  recordAudit(dependencies, {
    actorId: id,
    action: "firstAdminCreated",
    targetId: id,
    detail: "",
  });
}
