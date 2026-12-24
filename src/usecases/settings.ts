import { autoLogoutProblemOf } from "../domain/company-settings";
import type { PayrollLayoutColumn } from "../domain/company-settings";
import {
  canExportPayroll,
  describePayrollLayout,
  payrollLayoutProblemOf,
} from "./payroll";
import { isDateText } from "../domain/business-date";
import { placeMaxLength } from "../domain/punch";
import { defaultWarningPercent } from "../domain/overtime-agreement";
import { restIntervalOf, restIntervalProblemOf } from "../domain/rest-interval";
import { familyLeaveTypes } from "../domain/family-leave";
import {
  describeWeekdays,
  weekdayProblemOf,
  type CompanyCalendar,
} from "../domain/calendar";
import { closingDayProblemOf, closingPeriodOf } from "../domain/closing";
import { annualLeaveTypeId, type LeaveType } from "../domain/leave";
import { CloseStage } from "../domain/monthly-close";
import type { Employee } from "../domain/employee";
import {
  RequestKind,
  requestKindLabels,
  type RequestKind as RequestKindType,
} from "../domain/request";
import {
  agreementProblemsOf,
  type OvertimeAgreement,
} from "../domain/overtime-agreement";
import { actorOf } from "./actor";
import { recordAudit } from "./audit";
import { changeNoteText, type ChangeNote } from "../domain/rule-change";
import type { Dependencies } from "./dependencies";
import { withField } from "./input-field";
import {
  isClosedOn,
  reopenChangedMonths,
  reopenConfirmedMonths,
} from "./monthly-close";

export class SettingsRuleError extends Error {}

/** 会社の設定を変えられる人。人事・労務とシステム管理者。要件 J-01 */
const canEditCompany = (actor: Employee) =>
  actor.roles.includes("hr") || actor.roles.includes("admin");

/** 36協定の内容を登録する。人事・労務とシステム管理者だけができる。要件 F-01 */
export function saveOvertimeAgreement(
  dependencies: Dependencies,
  given: Employee,
  agreement: OvertimeAgreement,
  /** 変更の理由と承認。監査ログの理由に残す。要件 I-07 */
  note?: ChangeNote,
) {
  const actor = actorOf(dependencies, given.id, "36協定を登録");
  if (!canEditCompany(actor)) {
    throw new SettingsRuleError(
      "36協定を登録できるのは、人事・労務とシステム管理者です。",
    );
  }
  const problems = agreementProblemsOf(agreement);
  if (problems.length > 0) throw new SettingsRuleError(problems.join("\n"));
  const { settings } = dependencies.repositories;
  const before = settings.get().overtimeAgreement;
  settings.save({ ...settings.get(), overtimeAgreement: agreement });
  recordAudit(dependencies, {
    actorId: actor.id,
    action: "overtimeAgreementChanged",
    reason: changeNoteText(note),
    targetId: "company",
    detail: "",
    before: describeAgreement(before),
    after: describeAgreement(agreement),
  });
}

/** 36協定を、監査ログで読める日本語にする。英語の項目名を出さない。D-027 */
function describeAgreement(agreement: OvertimeAgreement | undefined) {
  if (agreement === undefined) return "";
  const hours = (minutes: number) => `${minutes / 60}時間`;
  const special = agreement.specialClause;
  return [
    `起算月${agreement.startMonth}月`,
    `月${hours(agreement.monthlyLimitMinutes)}`,
    `年${hours(agreement.yearlyLimitMinutes)}`,
    special === undefined
      ? "特別条項なし"
      : `特別条項：年${hours(special.yearlyLimitMinutes)}、休日労働を含め月${hours(special.monthlyWithHolidayCapMinutes)}で上限超過、年${special.monthsPerYear}回まで${special.driverYearlyLimitMinutes === undefined ? "" : `、運転の業務は年${hours(special.driverYearlyLimitMinutes)}`}`,
    agreement.validFrom === undefined
      ? undefined
      : `有効期間${agreement.validFrom}から${agreement.validTo ?? ""}まで`,
    `予告${agreement.warningPercent ?? defaultWarningPercent}%`,
  ]
    .filter((part) => part !== undefined)
    .join("、");
}

/**
 * 締め日を決める。無い時は月末締め。人事・労務とシステム管理者だけができる。要件 G-04
 * 締めた月が1件でもあれば変えられない。締めた月の記録を守るため。要件 G-02、受け入れ基準 AC-G05
 */
export function saveClosingDay(
  dependencies: Dependencies,
  given: Employee,
  closingDay: number | undefined,
  /** 変更の理由と承認。監査ログの理由に残す。要件 I-07 */
  note?: ChangeNote,
) {
  const actor = actorOf(dependencies, given.id, "締め日を変更");
  if (!canEditCompany(actor)) {
    throw new SettingsRuleError(
      "締め日を決められるのは、人事・労務とシステム管理者です。",
    );
  }
  const problem = closingDayProblemOf(closingDay);
  if (problem) throw new SettingsRuleError(problem);
  const { settings } = dependencies.repositories;
  // 締め日を変えると、締めた月の期間がずれ、締めた日が締めていない扱いになる。要件 G-02、G-04、受け入れ基準 AC-G05
  const closed = closedMonthsOldestFirst(dependencies);
  const [first] = closed;
  if (closingDay !== settings.get().closingDay && first) {
    throw new SettingsRuleError(
      `締めた月が${closed.length}件あるので、締め日は変えられません（最も古いのは ${first.employeeId} の ${first.month}分）。締め日を変えると締めた月の期間がずれ、締めた日が締めていない扱いになるためです。先に締めを解除してください。`,
    );
  }
  const labelOf = (day: number | undefined) =>
    day === undefined ? "月末" : `${day}日`;
  const before = settings.get().closingDay;
  settings.save({ ...settings.get(), closingDay });
  // 締め日が変わると、確定や承認をした月の期間が変わる。未確定に戻す（D-057）
  if (before !== closingDay) {
    dependencies.repositories.employees
      .list()
      .forEach(({ id }) =>
        reopenConfirmedMonths(dependencies, actor.id, id, "締め日が変わった"),
      );
  }
  recordAudit(dependencies, {
    actorId: actor.id,
    action: "closingDayChanged",
    reason: changeNoteText(note),
    targetId: "company",
    detail: labelOf(closingDay),
    before: labelOf(before),
    after: labelOf(closingDay),
  });
}

const payrollExportRuleLabel = (only: boolean) =>
  only ? "全員を締めた月だけ書き出す" : "未確定でも確かめて書き出せる";

/**
 * 給与向けのCSVを、全員を締めた月だけ書き出せるようにするか。人事・労務とシステム管理者だけが決める。要件 G-09、AC-G14
 * 締めていない人の数が給与に使われないよう、統制の強い会社が選べるようにする。監査ログに会社のルールの変更として残す
 * 変えた時は true。今と同じ値の時は何も変えず、監査ログも残さず false を返す
 */
export function saveClosedPayrollExportOnly(
  dependencies: Dependencies,
  given: Employee,
  only: boolean,
  /** 変更の理由と承認。監査ログの理由に残す。要件 I-07 */
  note?: ChangeNote,
) {
  const actor = actorOf(
    dependencies,
    given.id,
    "給与向けのCSVの書き出しの決まりを変更",
  );
  if (!canEditCompany(actor)) {
    throw new SettingsRuleError(
      "給与向けのCSVの書き出しの決まりを変えられるのは、人事・労務とシステム管理者です。",
    );
  }
  const { settings } = dependencies.repositories;
  const before = settings.get().closedPayrollExportOnly === true;
  if (before === only) return false;
  settings.save({
    ...settings.get(),
    closedPayrollExportOnly: only ? true : undefined,
  });
  recordAudit(dependencies, {
    actorId: actor.id,
    action: "payrollExportRuleChanged",
    reason: changeNoteText(note),
    targetId: "company",
    detail: payrollExportRuleLabel(only),
    before: payrollExportRuleLabel(before),
    after: payrollExportRuleLabel(only),
  });
  return true;
}

/**
 * 給与向けのCSVの列の並びと見出しを決める。人事・労務とシステム管理者だけができる。要件 G-05、AC-G16
 * undefined は初めの形に戻す。書き出す中身の数は変えないので、締めた月があっても変えられる
 * 変えた時だけ監査ログに残し、変えたかを返す
 */
export function savePayrollLayout(
  dependencies: Dependencies,
  given: Employee,
  layout: readonly PayrollLayoutColumn[] | undefined,
  /** 変更の理由と承認。監査ログの理由に残す。要件 I-07 */
  note?: ChangeNote,
) {
  const actor = actorOf(
    dependencies,
    given.id,
    "給与向けのCSVの列の並びと見出しを変更",
  );
  // 給与ソフトに合わせる列の並びは、給与の担当も決められる。要件 G-05、K-32
  if (!canExportPayroll(actor)) {
    throw new SettingsRuleError(
      "給与向けのCSVの列の並びと見出しを変えられるのは、人事・労務、給与の担当、システム管理者です。",
    );
  }
  const cleaned = layout?.map(({ key, label }) => ({
    key,
    label: label.trim(),
  }));
  if (cleaned !== undefined) {
    const problem = payrollLayoutProblemOf(cleaned);
    if (problem !== undefined) {
      throw withField(new SettingsRuleError(problem), "payrollLayout");
    }
  }
  const { settings } = dependencies.repositories;
  const before = settings.get().payrollLayout;
  const beforeText = describePayrollLayout(before);
  const afterText = describePayrollLayout(cleaned);
  if (beforeText === afterText) return false;
  settings.save({ ...settings.get(), payrollLayout: cleaned });
  recordAudit(dependencies, {
    actorId: actor.id,
    action: "payrollLayoutChanged",
    reason: changeNoteText(note),
    targetId: "company",
    detail: afterText,
    before: beforeText,
    after: afterText,
  });
  return true;
}

/**
 * 操作が無いまま自動でログアウトするまでの分を決める。undefined は使わない。システム管理者だけができる
 * 共用の端末で、前の人のまま次の人が打刻するのを防ぐ。要件 K-31、AC-K66
 * データはブラウザごとに保存するので、この設定もそのブラウザの分だけに効く
 */
export function saveAutoLogoutMinutes(
  dependencies: Dependencies,
  given: Employee,
  minutes: number | undefined,
  /** 変更の理由と承認。監査ログの理由に残す。要件 I-07 */
  note?: ChangeNote,
) {
  const actor = actorOf(
    dependencies,
    given.id,
    "自動でログアウトするまでの時間を変更",
  );
  // ログインと端末の守りの設定なので、システム管理者だけが決める
  if (!actor.roles.includes("admin")) {
    throw new SettingsRuleError(
      "自動でログアウトするまでの時間を決められるのは、システム管理者です。",
    );
  }
  if (minutes !== undefined) {
    const problem = autoLogoutProblemOf(minutes);
    if (problem) {
      throw withField(new SettingsRuleError(problem), "autoLogoutMinutes");
    }
  }
  const { settings } = dependencies.repositories;
  const before = settings.get().autoLogoutMinutes;
  if (before === minutes) return false;
  settings.save({ ...settings.get(), autoLogoutMinutes: minutes });
  const labelOf = (value: number | undefined) =>
    value === undefined ? "使わない" : `${value}分`;
  recordAudit(dependencies, {
    actorId: actor.id,
    action: "autoLogoutChanged",
    reason: changeNoteText(note),
    targetId: "company",
    detail: labelOf(minutes),
    before: labelOf(before),
    after: labelOf(minutes),
  });
  return true;
}

/**
 * 勤務間インターバル（休息の時間）を決める。分。0にすると使わない。人事・労務とシステム管理者だけができる
 * 勤務表の印だけに使い、計算した時間は変えないので、締めた月があっても変えられる
 * 要件 C-07、受け入れ基準 AC-C21、AC-C22、対応表の L-50
 */
export function saveRestInterval(
  dependencies: Dependencies,
  given: Employee,
  minutes: number,
  /** 変更の理由と承認。監査ログの理由に残す。要件 I-07 */
  note?: ChangeNote,
) {
  const actor = actorOf(dependencies, given.id, "勤務間インターバルを変更");
  if (!canEditCompany(actor)) {
    throw new SettingsRuleError(
      "勤務間インターバルを決められるのは、人事・労務とシステム管理者です。",
    );
  }
  const problem = restIntervalProblemOf(minutes);
  if (problem) throw new SettingsRuleError(problem);
  const { settings } = dependencies.repositories;
  const before = restIntervalOf(settings.get());
  if (before === minutes) return false;
  settings.save({ ...settings.get(), restIntervalMinutes: minutes });
  const labelOf = (value: number) =>
    value === 0 ? "使わない" : `${value / 60}時間`;
  recordAudit(dependencies, {
    actorId: actor.id,
    action: "restIntervalChanged",
    reason: changeNoteText(note),
    targetId: "company",
    detail: labelOf(minutes),
    before: labelOf(before),
    after: labelOf(minutes),
  });
  return true;
}

function describeCalendar(calendar: CompanyCalendar) {
  return `${describeWeekdays(calendar)}、休日 ${calendar.holidays.length}日`;
}

const sortedWeekdays = (calendar: CompanyCalendar) =>
  [...new Set(calendar.scheduledHolidayWeekdays)].sort().join();

const sameWeekdays = (a: CompanyCalendar, b: CompanyCalendar) =>
  a.legalHolidayWeekday === b.legalHolidayWeekday &&
  sortedWeekdays(a) === sortedWeekdays(b);

/** 締めた月の記録。月の古い順 */
function closedMonthsOldestFirst(dependencies: Dependencies) {
  return dependencies.repositories.monthlyCloses
    .list()
    .filter(({ stage }) => stage === CloseStage.closed)
    .toSorted((a, b) => a.month.localeCompare(b.month));
}

/**
 * 休日の決まりと、祝日と会社の休日を登録する。要件 H-03、画面 S-15
 * 法定休日の曜日は必ず1つ置く（労働基準法第35条の週1日の休日）。所定休日の曜日は法定休日と重ねない（AC-H12）
 * 締めた月に入る日の休日は足せず、外せない（AC-H11）
 * 曜日の決まりは日付を問わずに効くため、締めた月が1件でもあれば変えない。締め日（AC-G05）と勤務形態（AC-B12）の守りに合わせる（AC-H14）
 */
export function saveCalendar(
  dependencies: Dependencies,
  given: Employee,
  calendar: CompanyCalendar,
  /** 変更の理由と承認。監査ログの理由に残す。要件 I-07 */
  note?: ChangeNote,
) {
  const actor = actorOf(dependencies, given.id, "休日を登録");
  if (!canEditCompany(actor)) {
    throw new SettingsRuleError(
      "休日を登録できるのは、人事・労務とシステム管理者です。",
    );
  }
  const weekdayProblem = weekdayProblemOf(calendar);
  if (weekdayProblem) throw new SettingsRuleError(weekdayProblem);
  const { settings, employees } = dependencies.repositories;
  const before = settings.get().calendar;
  const holidays = [...new Set(calendar.holidays)].sort();
  const badDate = holidays.find((date) => !isDateText(date));
  if (badDate !== undefined) {
    throw withField(
      new SettingsRuleError(`休日 ${badDate} は年-月-日で入れてください。`),
      "holidays",
    );
  }
  const next: CompanyCalendar = {
    legalHolidayWeekday: calendar.legalHolidayWeekday,
    scheduledHolidayWeekdays: [
      ...new Set(calendar.scheduledHolidayWeekdays),
    ].sort(),
    holidays,
  };
  const [closed, ...moreClosed] = closedMonthsOldestFirst(dependencies);
  if (closed && !sameWeekdays(before, next)) {
    throw new SettingsRuleError(
      `締めた月が${moreClosed.length + 1}件あるので、法定休日と所定休日の曜日は変えられません（最も古いのは ${closed.employeeId} の ${closed.month}分）。曜日の決まりは締めた月の計算にも及ぶためです。先に締めを解除してください。`,
    );
  }
  const changed = [
    ...holidays.filter((date) => !before.holidays.includes(date)),
    ...before.holidays.filter((date) => !holidays.includes(date)),
  ];
  const closedDate = changed.find((date) =>
    employees.list().some(({ id }) => isClosedOn(dependencies, id, date)),
  );
  if (closedDate !== undefined) {
    throw new SettingsRuleError(
      `${closedDate} は締めた月に入るので、休日を変えられません。先に締めを解除してください。`,
    );
  }
  settings.save({ ...settings.get(), calendar: next });
  // 休日が変わると、その日の区分と時間数が変わる。確定や承認をした月は未確定に戻す。曜日の決まりが変わると、締めていない全部の月が変わる。D-047、AC-G17
  const weekdaysChanged = !sameWeekdays(before, next);
  const { closingDay } = settings.get();
  employees.list().forEach(({ id }) => {
    const dates = weekdaysChanged
      ? dependencies.repositories.monthlyCloses
          .list()
          .filter(
            (close) =>
              close.employeeId === id &&
              (close.stage === CloseStage.confirmed ||
                close.stage === CloseStage.approved),
          )
          .map(({ month }) => closingPeriodOf(month, closingDay).first)
      : changed;
    reopenChangedMonths(
      dependencies,
      actor.id,
      id,
      dates,
      weekdaysChanged ? "休日の曜日の決まりが変わった" : undefined,
    );
  });
  recordAudit(dependencies, {
    actorId: actor.id,
    action: "calendarChanged",
    reason: changeNoteText(note),
    targetId: "company",
    detail: changed.join("、"),
    before: describeCalendar(before),
    after: describeCalendar(next),
  });
}

/**
 * 休暇の種類を登録する。要件 E-05、画面 S-15
 * 年次有給休暇は外せず、有給のまま。名前は空にできず、重ねられない
 * 申請で使った種類は外せない（勤務表の表示と監査のため）
 */
export function saveLeaveTypes(
  dependencies: Dependencies,
  given: Employee,
  leaveTypes: readonly LeaveType[],
  /** 変更の理由と承認。監査ログの理由に残す。要件 I-07 */
  note?: ChangeNote,
) {
  const actor = actorOf(dependencies, given.id, "休暇の種類を登録");
  if (!canEditCompany(actor)) {
    throw new SettingsRuleError(
      "休暇の種類を登録できるのは、人事・労務とシステム管理者です。",
    );
  }
  const trimmed = leaveTypes.map((type) => ({
    ...type,
    name: type.name.trim(),
  }));
  const annual = trimmed.find(({ id }) => id === annualLeaveTypeId);
  if (!annual?.paid) {
    throw new SettingsRuleError("年次有給休暇は外せず、有給のままです。");
  }
  // 子の看護等休暇と介護休暇は法律の休暇なので外せない。名前と有給かどうかは会社が決める。要件 E-10
  const missingFamily = familyLeaveTypes.find(
    ({ id }) => !trimmed.some((type) => type.id === id),
  );
  if (missingFamily) {
    throw new SettingsRuleError(
      `${missingFamily.name}は法律で決まった休暇なので外せません。`,
    );
  }
  if (trimmed.some(({ name }) => name === "")) {
    throw withField(
      new SettingsRuleError("休暇の種類の名前を入れてください。"),
      "name",
    );
  }
  const names = trimmed.map(({ name }) => name);
  const twice = names.find((name, index) => names.indexOf(name) !== index);
  if (twice !== undefined) {
    throw new SettingsRuleError(`休暇の種類「${twice}」が2つあります。`);
  }
  const { settings, requests } = dependencies.repositories;
  const before = settings.get().leaveTypes;
  const removed = before.filter(
    ({ id }) => !trimmed.some((type) => type.id === id),
  );
  const used = removed.find(({ id }) =>
    requests.list().some((request) => request.leave?.typeId === id),
  );
  if (used) {
    throw new SettingsRuleError(
      `「${used.name}」は申請で使われているので、外せません。`,
    );
  }
  const describe = (types: readonly LeaveType[]) =>
    types
      .map(({ name, paid }) => `${name}（${paid ? "有給" : "無給"}）`)
      .join("、");
  settings.save({ ...settings.get(), leaveTypes: trimmed });
  // 有給か無給かが変わると、その休暇を取った人の月の中身（給与向けの有給の日数）が変わる。未確定に戻す（D-057）
  const paidChanged = trimmed
    .filter((type) =>
      before.some(({ id, paid }) => id === type.id && paid !== type.paid),
    )
    .map(({ id }) => id);
  if (paidChanged.length > 0) {
    const takers = new Set(
      requests
        .list()
        .filter(
          (request) =>
            request.leave !== undefined &&
            paidChanged.includes(request.leave.typeId),
        )
        .map(({ applicantId }) => applicantId),
    );
    takers.forEach((id) =>
      reopenConfirmedMonths(
        dependencies,
        actor.id,
        id,
        "休暇の種類の有給か無給かが変わった",
      ),
    );
  }
  recordAudit(dependencies, {
    actorId: actor.id,
    action: "leaveTypesChanged",
    reason: changeNoteText(note),
    targetId: "company",
    detail: "",
    before: describe(before),
    after: describe(trimmed),
  });
}

/**
 * 2段の承認にする申請の種類を決める。人事・労務とシステム管理者だけができる。会社のルールの変更として監査ログに残す
 * 決めた後に1段目を承認した申請から2段になる。すでに承認待ちの申請も、まだ1段目の承認が済んでいなければ2段になる
 * 要件 D-07、受け入れ基準 AC-D29
 */
export function saveTwoStepApprovalKinds(
  dependencies: Dependencies,
  given: Employee,
  kinds: readonly RequestKindType[],
  /** 変更の理由と承認。監査ログの理由に残す。要件 I-07 */
  note?: ChangeNote,
) {
  const actor = actorOf(
    dependencies,
    given.id,
    "2段の承認にする申請の種類を変更",
  );
  if (!canEditCompany(actor)) {
    throw new SettingsRuleError(
      "2段の承認にする申請の種類を決められるのは、人事・労務とシステム管理者です。",
    );
  }
  const known = Object.values(RequestKind);
  if (kinds.some((kind) => !known.includes(kind))) {
    throw new SettingsRuleError("知らない申請の種類があります。");
  }
  // 並びは申請の種類の並びにそろえ、重なりを除く
  const next = known.filter((kind) => kinds.includes(kind));
  const { settings } = dependencies.repositories;
  const before = settings.get().twoStepApprovalKinds ?? [];
  if (
    before.length === next.length &&
    before.every((kind, index) => kind === next[index])
  ) {
    return false;
  }
  settings.save({
    ...settings.get(),
    twoStepApprovalKinds: next.length === 0 ? undefined : next,
  });
  const labelOf = (list: readonly RequestKindType[]) =>
    list.length === 0
      ? "なし（すべて1段）"
      : list.map((kind) => requestKindLabels[kind]).join("、");
  recordAudit(dependencies, {
    actorId: actor.id,
    action: "twoStepApprovalChanged",
    reason: changeNoteText(note),
    targetId: "company",
    detail: labelOf(next),
    before: labelOf(before),
    after: labelOf(next),
  });
  return true;
}

/** 勤務先の一覧に入れられる数 */
export const workSitesMax = 200;

/**
 * 勤務先（店舗、現場）の一覧を決める。人事・労務とシステム管理者。前後の空白を除き、空の行と重なりを除く
 * 名前は打刻の場所の名前と同じ長さまで。変えた時は true。要件 A-13、AC-A13
 */
export function saveWorkSites(
  dependencies: Dependencies,
  given: Employee,
  sites: readonly string[],
  /** 変更の理由と承認。監査ログの理由に残す。要件 I-07 */
  note?: ChangeNote,
) {
  const actor = actorOf(dependencies, given.id, "勤務先の一覧を変更");
  if (!canEditCompany(actor)) {
    throw new SettingsRuleError(
      "勤務先の一覧を決められるのは、人事・労務とシステム管理者です。",
    );
  }
  const next = [
    ...new Set(sites.map((site) => site.trim()).filter((site) => site !== "")),
  ];
  const tooLong = next.find((site) => site.length > placeMaxLength);
  if (tooLong !== undefined) {
    throw new SettingsRuleError(
      `勤務先の名前は${placeMaxLength}文字までにしてください（${tooLong.slice(0, 10)}…）。`,
    );
  }
  if (next.length > workSitesMax) {
    throw new SettingsRuleError(
      `勤務先は${workSitesMax}か所までにしてください。`,
    );
  }
  const { settings } = dependencies.repositories;
  const before = settings.get().workSites ?? [];
  if (
    before.length === next.length &&
    before.every((site, index) => site === next[index])
  ) {
    return false;
  }
  settings.save({
    ...settings.get(),
    workSites: next.length === 0 ? undefined : next,
  });
  const labelOf = (list: readonly string[]) =>
    list.length === 0 ? "なし" : list.join("、");
  recordAudit(dependencies, {
    actorId: actor.id,
    action: "workSitesChanged",
    reason: changeNoteText(note),
    targetId: "company",
    detail: `${next.length}か所`,
    before: labelOf(before),
    after: labelOf(next),
  });
  return true;
}

/** 時間単位の年次有給休暇の労使協定の名前の長さ */
export const hourlyAnnualLeaveAgreementMaxLength = 60;

/**
 * 時間単位の年次有給休暇の労使協定（名前か締結日）を決める。空にすると時間単位では取れなくなる
 * 人事・労務とシステム管理者。変えた時は true。第39条第4項、要件 E-06、AC-E41
 */
export function saveHourlyAnnualLeaveAgreement(
  dependencies: Dependencies,
  given: Employee,
  agreement: string,
  /** 変更の理由と承認。監査ログの理由に残す。要件 I-07 */
  note?: ChangeNote,
) {
  const actor = actorOf(
    dependencies,
    given.id,
    "時間単位の年次有給休暇の労使協定を変更",
  );
  if (!canEditCompany(actor)) {
    throw new SettingsRuleError(
      "時間単位の年次有給休暇の労使協定を決められるのは、人事・労務とシステム管理者です。",
    );
  }
  const next = agreement.trim();
  if (/[\r\n]/.test(next)) {
    throw new SettingsRuleError("労使協定の名前は1行で書いてください。");
  }
  if (next.length > hourlyAnnualLeaveAgreementMaxLength) {
    throw new SettingsRuleError(
      `労使協定の名前は${hourlyAnnualLeaveAgreementMaxLength}文字までにしてください。`,
    );
  }
  const { settings } = dependencies.repositories;
  const before = settings.get().hourlyAnnualLeaveAgreement ?? "";
  if (before === next) return false;
  settings.save({
    ...settings.get(),
    hourlyAnnualLeaveAgreement: next === "" ? undefined : next,
  });
  const labelOf = (value: string) =>
    value === "" ? "なし（時間単位は使わない）" : value;
  recordAudit(dependencies, {
    actorId: actor.id,
    action: "hourlyAnnualLeaveChanged",
    reason: changeNoteText(note),
    targetId: "company",
    detail: labelOf(next),
    before: labelOf(before),
    after: labelOf(next),
  });
  return true;
}
