import { isDateText } from "../domain/business-date";
import type { CompanyCalendar } from "../domain/calendar";
import { closingDayProblemOf } from "../domain/closing";
import { annualLeaveTypeId, type LeaveType } from "../domain/leave";
import { CloseStage } from "../domain/monthly-close";
import type { Employee } from "../domain/employee";
import {
  agreementProblemsOf,
  type OvertimeAgreement,
} from "../domain/overtime-agreement";
import { actorOf } from "./actor";
import { recordAudit } from "./audit";
import type { Dependencies } from "./dependencies";
import { withField } from "./input-field";
import { isClosedOn } from "./monthly-close";
import { restIntervalOf, restIntervalProblemOf } from "../domain/rest-interval";

export class SettingsRuleError extends Error {}

/** 会社の設定を変えられる人。人事・労務とシステム管理者。要件 J-01 */
const canEditCompany = (actor: Employee) =>
  actor.roles.includes("hr") || actor.roles.includes("admin");

/** 36協定の内容を登録する。人事・労務とシステム管理者だけができる。要件 F-01 */
export function saveOvertimeAgreement(
  dependencies: Dependencies,
  given: Employee,
  agreement: OvertimeAgreement,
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
    targetId: "company",
    detail: JSON.stringify(agreement),
    before: JSON.stringify(before),
    after: JSON.stringify(agreement),
  });
}

/**
 * 締め日を決める。無い時は月末締め。人事・労務とシステム管理者だけができる。要件 G-04
 * 締めた月が1件でもあれば変えられない。締めた月の記録を守るため。要件 G-02、受け入れ基準 AC-G05
 */
export function saveClosingDay(
  dependencies: Dependencies,
  given: Employee,
  closingDay: number | undefined,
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
  recordAudit(dependencies, {
    actorId: actor.id,
    action: "closingDayChanged",
    targetId: "company",
    detail: labelOf(closingDay),
    before: labelOf(before),
    after: labelOf(closingDay),
  });
}

/**
 * 休息の時間（勤務間インターバル）を決める。分。0にすると使わない。人事・労務とシステム管理者だけができる
 * 勤務表の印だけに使い、計算した時間は変えないので、締めた月があっても変えられる
 * 要件 C-07、受け入れ基準 AC-C21、AC-C22、対応表の L-50
 */
export function saveRestInterval(
  dependencies: Dependencies,
  given: Employee,
  minutes: number,
) {
  const actor = actorOf(dependencies, given.id, "休息の時間を変更");
  if (!canEditCompany(actor)) {
    throw new SettingsRuleError(
      "休息の時間を決められるのは、人事・労務とシステム管理者です。",
    );
  }
  const problem = restIntervalProblemOf(minutes);
  if (problem) throw new SettingsRuleError(problem);
  const { settings } = dependencies.repositories;
  const before = restIntervalOf(settings.get());
  settings.save({ ...settings.get(), restIntervalMinutes: minutes });
  const labelOf = (value: number) =>
    value === 0 ? "使わない" : `${value / 60}時間`;
  recordAudit(dependencies, {
    actorId: actor.id,
    action: "restIntervalChanged",
    targetId: "company",
    detail: labelOf(minutes),
    before: labelOf(before),
    after: labelOf(minutes),
  });
}

const weekdayNames = ["日", "月", "火", "水", "木", "金", "土"];

function describeCalendar(calendar: CompanyCalendar) {
  const scheduled = [...calendar.scheduledHolidayWeekdays]
    .sort()
    .map((day) => weekdayNames[day])
    .join("");
  return `法定休日 ${weekdayNames[calendar.legalHolidayWeekday]}、所定休日 ${scheduled || "なし"}、休日 ${calendar.holidays.length}日`;
}

const isWeekday = (day: number) =>
  Number.isInteger(day) && day >= 0 && day <= 6;

/**
 * 曜日の決まりが正しいか。法定休日の曜日は必ず1つ置き、所定休日の曜日と重ねない
 * 重なる曜日は黙って捨てず、理由を出して断る。要件 H-03、受け入れ基準 AC-H12
 */
function weekdayProblemOf(calendar: CompanyCalendar) {
  const { legalHolidayWeekday, scheduledHolidayWeekdays } = calendar;
  if (![legalHolidayWeekday, ...scheduledHolidayWeekdays].every(isWeekday)) {
    return "曜日は日曜から土曜の中から選んでください。";
  }
  if (scheduledHolidayWeekdays.includes(legalHolidayWeekday)) {
    return `${weekdayNames[legalHolidayWeekday]}曜は所定休日の曜日なので、法定休日の曜日にできません。先に所定休日の曜日から外してください。`;
  }
  return undefined;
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
  recordAudit(dependencies, {
    actorId: actor.id,
    action: "calendarChanged",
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
  recordAudit(dependencies, {
    actorId: actor.id,
    action: "leaveTypesChanged",
    targetId: "company",
    detail: "",
    before: describe(before),
    after: describe(trimmed),
  });
}
