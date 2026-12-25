import {
  CollectionName,
  storageFullNextStep,
  type CollectionStore,
} from "../data/collection-store";
import { collectionLabels, exportBackup, importBackup } from "../data/backup";
import { loadTestData, testDataVersion } from "../demo/test-data";
import type { Employee, EmployeeId } from "../domain/employee";
import { monthOfDate } from "../domain/closing";
import { CloseStage } from "../domain/monthly-close";
import { RequestStatus } from "../domain/request";
import { actorOf } from "./actor";
import {
  consumeConfirmation,
  otherAdminsOf,
  type SecondAdminConfirmation,
} from "./auth";
import { recordAuditIfRoom } from "./audit";
import type { Dependencies } from "./dependencies";

export class DataManagementError extends Error {}

/** データの読み込みと置き換えの監査ログの対象 */
const dataTargetId = "data";

/** データの読み込みと置き換えは、システム管理者だけができる。権限は保存されている値で確かめる */
function adminOf(dependencies: Dependencies, actorId: EmployeeId): Employee {
  const actor = actorOf(
    dependencies,
    actorId,
    "データを書き出し、読み込み、置き換え",
  );
  if (!actor.roles.includes("admin")) {
    throw new DataManagementError(
      "データの書き出し、読み込み、置き換えは、システム管理者だけができます。",
    );
  }
  return actor;
}

/**
 * 監査ログを足す。操作した人と権限は、置き換える前に確かめたものを使う
 * 置き換えた後のデータに、その人がいるとは限らないため
 */
function recordDataAudit(
  dependencies: Dependencies,
  actor: Employee,
  action: string,
  detail: string,
  importedAuditLogs?: number,
) {
  dependencies.repositories.auditLogs.append({
    id: dependencies.createId(),
    actorId: actor.id,
    actorRoles: actor.roles,
    action,
    targetId: dataTargetId,
    occurredAt: dependencies.now().toISOString(),
    detail,
    // 監査ログの印を確かめる時に、読み込んだ記録の範囲に使う。要件 I-06
    ...(importedAuditLogs === undefined ? {} : { importedAuditLogs }),
  });
}

/** 労働基準法第109条で保存が要る記録の集まり。自社で使い始めた後は、読み込みで減らさない。L-21 */
const keptCollections = [
  CollectionName.employees,
  CollectionName.punches,
  CollectionName.requests,
  CollectionName.monthlyRecords,
  CollectionName.monthlyCloses,
] as const;

/** 勤怠の記録があるか。従業員だけの時（最初の管理者を登録しただけの時など）は、まだ守る記録が無い */
const attendanceCollections = keptCollections.filter(
  (name) => name !== CollectionName.employees,
);

const idsOf = (items: readonly unknown[]) =>
  new Set(items.map((item) => (item as { id?: unknown }).id));

/**
 * 自社で使い始めた後の記録を、読み込みで消さないための確かめ。L-21、AC-K36
 * 試しのデータの時と、勤怠の記録がまだ無い時は、どのファイルでも読み込める（別のブラウザに移す時など）
 * 自社の勤怠の記録がある時は、試しのデータのファイルを断り、今ある記録をすべて含むファイルだけを読み込む
 * 打刻、判断した申請、締めた月の記録は、中身が同じ時だけ読み込む。AC-K38
 */
function keepOwnRecords(
  store: CollectionStore,
  incoming: Readonly<Record<CollectionName, readonly unknown[]>>,
) {
  const current = (name: CollectionName) => store.read(name);
  const currentSettings = current(CollectionName.settings)[0] as
    { demoData?: unknown } | undefined;
  if (currentSettings?.demoData === true) return;
  if (attendanceCollections.every((name) => current(name).length === 0)) return;
  const incomingSettings = incoming.settings[0] as
    { demoData?: unknown } | undefined;
  if (incomingSettings?.demoData === true) {
    throw new DataManagementError(
      "試しのデータのファイルは、自社で使い始めた後は読み込めません。自社の打刻や締めた月などの記録は、労働基準法第109条で保存が必要なためです。今のデータは変わっていません。",
    );
  }
  const missing = keptCollections.find((name) => {
    const ids = idsOf(incoming[name]);
    return current(name).some(
      (item) => !ids.has((item as { id?: unknown }).id),
    );
  });
  if (missing !== undefined) {
    throw new DataManagementError(
      `このファイルには、今ある${collectionLabels[missing]}の記録が入っていないため、読み込みませんでした。労働基準法第109条で保存が必要な記録を減らさないためです。今のデータは変わっていません。今の記録を含む、新しく書き出したファイルを選んでください。`,
    );
  }
  const changed = unchangeableRecords.find(({ name, fixed }) => {
    const incomingById = byId(incoming[name]);
    return current(name).some(
      (item) =>
        fixed(item) &&
        !sameRecord(item, incomingById.get((item as { id?: unknown }).id)),
    );
  });
  if (changed !== undefined) {
    throw new DataManagementError(
      `このファイルでは、今ある${changed.label}が書き換えられているため、読み込みませんでした。労働基準法第109条で保存が必要な記録を、申請や締めの解除を通さずに変えないためです。今のデータは変わっていません。直す時は、申請か締めの解除で直してください。`,
    );
  }
  if (closedAbsenceChanged(current, incoming)) {
    throw new DataManagementError(
      "このファイルでは、締めた月の欠勤と決めた日が変わっているため、読み込みませんでした。欠勤日数は給与の控除の元で、締めた月の勤務表を、締めの解除を通さずに変えないためです。今のデータは変わっていません。直す時は、締めを解除してから勤務表で直してください。",
    );
  }
}

/**
 * 締めた月に入る日の「欠勤と決めた日」が、読み込みで消える、変わる、増えるか。新-77、AC-A17
 * 締めていない月の日は、勤務表で決め直せるので変わってよい
 */
function closedAbsenceChanged(
  current: (name: CollectionName) => readonly unknown[],
  incoming: Readonly<Record<CollectionName, readonly unknown[]>>,
) {
  const closingDay = (
    current(CollectionName.settings)[0] as { closingDay?: number } | undefined
  )?.closingDay;
  const closed = new Set(
    current(CollectionName.monthlyCloses)
      .map(
        (item) => item as { employeeId: string; month: string; stage: string },
      )
      .filter(({ stage }) => stage === CloseStage.closed)
      .map(({ employeeId, month }) => `${employeeId}:${month}`),
  );
  const inClosedMonth = (item: unknown) => {
    const { employeeId, date } = item as { employeeId: string; date: string };
    return closed.has(`${employeeId}:${monthOfDate(date, closingDay)}`);
  };
  const before = current(CollectionName.absenceDecisions).filter(inClosedMonth);
  const after = (incoming.absenceDecisions ?? []).filter(inClosedMonth);
  if (before.length !== after.length) return true;
  const afterById = byId(after);
  return before.some(
    (item) => !sameRecord(item, afterById.get((item as { id?: unknown }).id)),
  );
}

/**
 * 読み込みで中身を変えられない記録。L-21、AC-K38
 * 打刻は足すだけで、直しは申請で残す。判断した申請は変わらない。締めた月は、解除の理由を残してから変える
 */
export const unchangeableRecords: readonly Readonly<{
  name: CollectionName;
  label: string;
  fixed: (item: unknown) => boolean;
}>[] = [
  { name: CollectionName.punches, label: "打刻", fixed: () => true },
  {
    name: CollectionName.requests,
    label: "判断した申請",
    // 承認、差し戻し、取り消しの後は変わらない。承認待ちだけは、書き出した後に判断されることがある
    fixed: (item) =>
      (item as { status?: unknown }).status !== RequestStatus.pending,
  },
  {
    name: CollectionName.monthlyCloses,
    label: "締めた月の記録",
    fixed: (item) => (item as { stage?: unknown }).stage === CloseStage.closed,
  },
  {
    name: CollectionName.healthInterviewRequests,
    label: "受け付けた医師の面接指導の申出",
    // 受け付けた後は、申出の日と受け付けた日を変えない（安衛則第52条の3）。受付待ちは、書き出した後に受け付けられることがある
    fixed: (item) =>
      (item as { acceptedOn?: unknown }).acceptedOn !== undefined,
  },
  {
    name: CollectionName.healthMeasures,
    label: "健康・福祉確保措置の記録",
    // 措置を行った記録は、協定や決議の有効期間中とその後も保存する。記録した後は変えない。L-63
    fixed: () => true,
  },
];

/**
 * 読み込みで中身が変わってよい記録と、その理由。D-007 の再発防止
 * 記録の種類を足した時は、unchangeableRecords かここのどちらかに入れる。入れ忘れは単体テストで止まる
 */
export const changeableOnImport: Readonly<
  Partial<Record<CollectionName, string>>
> = {
  employees: "氏名や所属は変わる。今いる従業員を減らすことは別に断る",
  auditLogs: "今の監査ログに足すだけで、今ある監査ログは変わらない",
  workStyles: "勤務形態の設定は変わる",
  settings: "会社の設定は変わる",
  credentials: "パスワードは本人が決め直す",
  monthlyRecords: "前のシステムから移した月の合計は、移し直しで変わる",
  shiftAssignments: "シフトは月が始まる前に組み直す",
  onCallDuties: "オンコールの待機の日は、シフトと一緒に組み直す",
  absenceDecisions:
    "締めていない月の日は、本人、上長、人事・労務が勤務表で決め直せる。締めた月の日は、読み込みで変えられない（closedAbsenceChanged）",
  pcLogs:
    "パソコンの使用時間の記録は、会社の仕組みから書き出し直して読み込み直す",
};

const byId = (items: readonly unknown[]) =>
  new Map(items.map((item) => [(item as { id?: unknown }).id, item]));

/** 項目の並び順によらず、中身が同じか */
function sameRecord(a: unknown, b: unknown): boolean {
  return canonical(a) === canonical(b);
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .toSorted(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "undefined";
}

/**
 * 書き出したJSONを読み込み、今のデータを置き換える
 * それまでの監査ログは残し、読み込みも監査ログに残す。要件 I-01、I-02、AC-I03、AC-K02
 */
export function importData(
  dependencies: Dependencies,
  store: CollectionStore,
  actorId: EmployeeId,
  json: string,
  confirmation?: SecondAdminConfirmation,
) {
  const actor = adminOf(dependencies, actorId);
  // 自社のデータで、ほかのシステム管理者がいる時は、その人の確かめが要る。試しのデータは1人で試せるよう求めない。AC-K65
  if (
    needsSecondAdmin(dependencies, actorId) &&
    !consumeConfirmation(confirmation, actorId)
  ) {
    throw new DataManagementError(
      "自社のデータを置き換えるには、ほかのシステム管理者の確かめが要ります。",
    );
  }
  const { exportedAt, addedAuditLogs } = importBackup(store, json, (incoming) =>
    keepOwnRecords(store, incoming),
  );
  recordDataAudit(
    dependencies,
    actor,
    "data.import",
    `書き出した日時 ${exportedAt || "不明"}、足した監査ログ ${addedAuditLogs}件${confirmation ? `、確かめた人 ${confirmation.confirmerId}` : ""}`,
    addedAuditLogs,
  );
}

/** 置き換えの前に、2人目のシステム管理者の確かめが要るか。自社のデータで、ほかの管理者がいる時。要件 K-30、AC-K65 */
export const needsSecondAdmin = (
  dependencies: Dependencies,
  actorId: EmployeeId,
) =>
  !isDemoData(dependencies) && otherAdminsOf(dependencies, actorId).length > 0;

/** 試しのデータで動いているか。自社の記録を消す操作は、この時だけできる。L-21、AC-K35 */
export function isDemoData(dependencies: Dependencies): boolean {
  return dependencies.repositories.settings.get().demoData === true;
}

/**
 * 前の版で読み込んだ試しのデータが残っているか。紹介ページの説明と会社や人が違うため、置き換えを促す。不具合 D-023
 */
export function isOutdatedDemoData(dependencies: Dependencies): boolean {
  const settings = dependencies.repositories.settings.get();
  return (
    settings.demoData === true && settings.demoDataVersion !== testDataVersion
  );
}

/** 自社で使い始めた後の記録は、保存の期間のあいだ消せないことの知らせ。L-21 */
export const ownRecordsKeptMessage =
  "自社で使い始めた後の打刻や締めた月などの記録は、労働基準法第109条で保存が必要なため、消したり試しのデータで置き換えたりできません。";

function requireDemoData(dependencies: Dependencies) {
  if (!isDemoData(dependencies)) {
    throw new DataManagementError(ownRecordsKeptMessage);
  }
}

/**
 * 今のデータを試しのデータに置き換える
 * それまでの監査ログは残し、置き換えも監査ログに残す。要件 I-01、I-02、AC-I03
 * 試しのデータの時だけできる。自社の記録は保存の期間のあいだ消さない。L-21
 */
export async function resetToTestData(
  dependencies: Dependencies,
  store: CollectionStore,
  actorId: EmployeeId,
) {
  const actor = adminOf(dependencies, actorId);
  requireDemoData(dependencies);
  await loadTestData(store, dependencies.now());
  recordDataAudit(
    dependencies,
    actor,
    "data.reset",
    "試しのデータで置き換えた",
  );
}

/**
 * 試した後に自社で始めるため、監査ログのほかのデータをすべて消す
 * 従業員がいなくなるので、ログインの画面に「はじめに」が出て、会社と最初の管理者を登録できる。AC-K35
 * 監査ログは消さず、消したことも残す
 * 試しのデータの時だけできる。自社の記録は保存の期間のあいだ消さない。L-21
 */
export function clearForOwnCompany(
  dependencies: Dependencies,
  store: CollectionStore,
  actorId: EmployeeId,
) {
  const actor = adminOf(dependencies, actorId);
  requireDemoData(dependencies);
  Object.values(CollectionName)
    .filter((name) => name !== CollectionName.auditLogs)
    .forEach((name) => store.write(name, []));
  recordDataAudit(
    dependencies,
    actor,
    "data.cleared",
    "自社で始めるため、監査ログのほかのデータを消した",
  );
}

/** 保存の容量がいっぱいで、書き出したことの記録を残せなかった時の知らせ。書き出しはできている。AC-K14 */
export const exportUnrecordedMessage = `保存の容量がいっぱいのため、データを書き出したことの記録を残せませんでした。書き出しはできています。${storageFullNextStep()}`;

/**
 * 今のデータをすべて書き出す。誰がいつ書き出したかを監査ログに残す。要件 I-01、AC-K17
 * 全員の勤怠を持ち出す操作なので、後から追えるようにする。書き出しを促す知らせ（AC-K18）も、この記録から最後に書き出した日時を知る
 * 書き出しの記録を、書き出すファイルにも入れる。保存の容量がいっぱいで残せない時も書き出しは止めず、残せなかったことを recorded で返す。AC-K14
 */
export function exportData(
  dependencies: Dependencies,
  store: CollectionStore,
  actorId: EmployeeId,
) {
  const actor = adminOf(dependencies, actorId);
  const recorded = recordAuditIfRoom(dependencies, {
    actorId: actor.id,
    actorRoles: actor.roles,
    action: "data.export",
    targetId: dataTargetId,
    detail: "すべてのデータをJSONで書き出した",
  });
  return { backup: exportBackup(store, dependencies.now()), recorded };
}

/** 手元にこの時点のデータのファイルがあると言える操作。書き出し、読み込み、試しのデータへの置き換え */
const backedUpActions = new Set(["data.export", "data.import", "data.reset"]);

/** 最後に書き出した（読み込んだ、試しのデータに置き換えた）日時。一度も無ければ undefined */
export function lastBackedUpAt(dependencies: Dependencies): string | undefined {
  return dependencies.repositories.auditLogs
    .list()
    .filter((log) => backedUpActions.has(log.action))
    .map((log) => log.occurredAt)
    .sort()
    .at(-1);
}

/** 書き出しを促すまでの日数。Safari は7日間操作の無いサイトのデータを消すため、それより前に促す */
export const backupReminderDays = 6;

/**
 * システム管理者に、書き出しを促す知らせ。AC-K18
 * 最後に書き出した（読み込んだ、試しのデータに置き換えた）日時から、6日たったら出す
 * 一度もしていない時は、データを使い始めた日時（いちばん古い監査ログ）から数える。使い始めた直後には出さない
 */
export function backupReminderFor(
  dependencies: Dependencies,
  user: Employee,
): string | undefined {
  if (!user.roles.includes("admin")) return undefined;
  const logs = dependencies.repositories.auditLogs.list();
  const backedUp = lastBackedUpAt(dependencies);
  const since = backedUp ?? logs.map((log) => log.occurredAt).sort()[0];
  if (since === undefined) return undefined;
  const days = Math.floor(
    (dependencies.now().getTime() - new Date(since).getTime()) / 86_400_000,
  );
  if (days < backupReminderDays) return undefined;
  const what =
    backedUp === undefined
      ? `データを使い始めてから${days}日、一度も書き出していません。`
      : `最後に書き出してから${days}日たちました。`;
  return `${what}データはこのブラウザの中にだけあり、消えると戻せません。Safari は7日間使わないとデータを消します。データ管理で「JSONで書き出す」を押してください。`;
}
