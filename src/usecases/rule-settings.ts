import type { CompanyCalendar } from "../domain/calendar";
import type { Employee } from "../domain/employee";
import type { LeaveType } from "../domain/leave";
import type { OvertimeAgreement } from "../domain/overtime-agreement";
import { restIntervalOf } from "../domain/rest-interval";
import type { ChangeNote } from "../domain/rule-change";
import type { Dependencies } from "./dependencies";
import {
  saveCalendar,
  saveClosedPayrollExportOnly,
  saveClosingDay,
  saveLeaveTypes,
  saveOvertimeAgreement,
  saveRestInterval,
  SettingsRuleError,
} from "./settings";

/**
 * 会社のルールの設定ファイル。勤怠の記録は入れず、会社のルールだけを持つ。要件 K-28
 * 自社のルールから作った設定の案（AIが作ったものなど）を、勤怠の記録を置き換えずに試しに入れるために使う
 */
export const ruleSettingsFormat = "kynt-ai-rules";
export const ruleSettingsVersion = 1;

/** 設定ファイルに入れられる項目と、画面で読む名前。並びは読み込む順 */
export const ruleSettingsItems = {
  calendar: "休日の決まりと休日",
  leaveTypes: "休暇の種類",
  overtimeAgreement: "36協定",
  closingDay: "締め日",
  closedPayrollExportOnly: "給与向けのCSVの書き出しの決まり",
  restIntervalMinutes: "勤務間インターバル",
} as const;

type RuleItem = keyof typeof ruleSettingsItems;

const itemNames = Object.keys(ruleSettingsItems) as RuleItem[];

/** 今の会社のルールを、設定ファイルの中身（JSON）にする。月末締めと特別条項なしは null で表す */
export function ruleSettingsFileOf(dependencies: Dependencies): string {
  const settings = dependencies.repositories.settings.get();
  const agreement = settings.overtimeAgreement;
  return `${JSON.stringify(
    {
      format: ruleSettingsFormat,
      version: ruleSettingsVersion,
      calendar: settings.calendar,
      leaveTypes: settings.leaveTypes,
      overtimeAgreement: {
        ...agreement,
        specialClause: agreement.specialClause ?? null,
      },
      closingDay: settings.closingDay ?? null,
      closedPayrollExportOnly: settings.closedPayrollExportOnly === true,
      restIntervalMinutes: restIntervalOf(settings),
    },
    null,
    2,
  )}\n`;
}

const fail = (message: string): never => {
  throw new SettingsRuleError(message);
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isMinutes = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) >= 0;

function calendarOf(value: unknown): CompanyCalendar {
  if (
    !isRecord(value) ||
    !Number.isInteger(value.legalHolidayWeekday) ||
    !Array.isArray(value.scheduledHolidayWeekdays) ||
    !value.scheduledHolidayWeekdays.every((day) => Number.isInteger(day)) ||
    !Array.isArray(value.holidays) ||
    !value.holidays.every((date) => typeof date === "string")
  ) {
    return fail(
      "休日の決まり（calendar）は、legalHolidayWeekday（曜日の番号）、scheduledHolidayWeekdays（曜日の番号の並び）、holidays（年-月-日の並び）で書いてください。",
    );
  }
  return {
    legalHolidayWeekday:
      value.legalHolidayWeekday as CompanyCalendar["legalHolidayWeekday"],
    scheduledHolidayWeekdays:
      value.scheduledHolidayWeekdays as CompanyCalendar["scheduledHolidayWeekdays"],
    holidays: value.holidays as string[],
  };
}

function leaveTypesOf(value: unknown): LeaveType[] {
  if (
    !Array.isArray(value) ||
    !value.every(
      (type) =>
        isRecord(type) &&
        typeof type.id === "string" &&
        typeof type.name === "string" &&
        typeof type.paid === "boolean",
    )
  ) {
    return fail(
      "休暇の種類（leaveTypes）は、id、name、paid（有給なら true）を持つ並びで書いてください。",
    );
  }
  return value.map(({ id, name, paid }) => ({ id, name, paid }) as LeaveType);
}

const optionalText = (value: unknown) =>
  value === undefined || value === null || typeof value === "string";

function agreementOf(value: unknown): OvertimeAgreement {
  const special = isRecord(value) ? value.specialClause : undefined;
  if (
    !isRecord(value) ||
    !Number.isInteger(value.startMonth) ||
    !isMinutes(value.monthlyLimitMinutes) ||
    !isMinutes(value.yearlyLimitMinutes) ||
    !(
      special === undefined ||
      special === null ||
      (isRecord(special) &&
        isMinutes(special.yearlyLimitMinutes) &&
        isMinutes(special.monthlyWithHolidayCapMinutes) &&
        isMinutes(special.monthsPerYear) &&
        (special.driverYearlyLimitMinutes === undefined ||
          special.driverYearlyLimitMinutes === null ||
          isMinutes(special.driverYearlyLimitMinutes)))
    ) ||
    !optionalText(value.validFrom) ||
    !optionalText(value.validTo) ||
    !(
      value.warningPercent === undefined ||
      value.warningPercent === null ||
      typeof value.warningPercent === "number"
    )
  ) {
    return fail(
      "36協定（overtimeAgreement）は、startMonth（起算月）、monthlyLimitMinutes と yearlyLimitMinutes（分の整数）、specialClause（特別条項、無い時は null）で書いてください。",
    );
  }
  const text = (field: unknown) =>
    typeof field === "string" ? field : undefined;
  return {
    startMonth: value.startMonth as number,
    monthlyLimitMinutes: value.monthlyLimitMinutes,
    yearlyLimitMinutes: value.yearlyLimitMinutes,
    specialClause: isRecord(special)
      ? {
          yearlyLimitMinutes: special.yearlyLimitMinutes as number,
          monthlyWithHolidayCapMinutes:
            special.monthlyWithHolidayCapMinutes as number,
          monthsPerYear: special.monthsPerYear as number,
          driverYearlyLimitMinutes:
            typeof special.driverYearlyLimitMinutes === "number"
              ? special.driverYearlyLimitMinutes
              : undefined,
        }
      : undefined,
    validFrom: text(value.validFrom),
    validTo: text(value.validTo),
    warningPercent:
      typeof value.warningPercent === "number"
        ? value.warningPercent
        : undefined,
  };
}

/** 中身が同じか。項目の並び順と、無い項目の書き方（undefined と null）によらない */
function same(a: unknown, b: unknown): boolean {
  return canonical(a) === canonical(b);
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (isRecord(value)) {
    return `{${Object.entries(value)
      .filter(([, v]) => v !== undefined && v !== null)
      .toSorted(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/**
 * 会社のルールの設定ファイルを読み込む。勤怠の記録（打刻、申請、締めた月など）は変えない。要件 K-28、受け入れ基準 AC-K62、AC-K63
 * 書いた項目だけを変え、書いていない項目は今のまま。項目ごとに画面で登録する時と同じ確かめを通し、どれか1つでも断られたら何も変えない
 * 変えた項目は、それぞれ会社のルールの変更として監査ログに残す（要件 I-07）
 * 変えた項目の名前を返す。今と同じ項目は数えない
 */
export function importRuleSettings(
  dependencies: Dependencies,
  given: Employee,
  json: string,
  note?: ChangeNote,
): string[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return fail("設定ファイルをJSONとして読めませんでした。");
  }
  if (
    !isRecord(parsed) ||
    parsed.format !== ruleSettingsFormat ||
    parsed.version !== ruleSettingsVersion
  ) {
    return fail(
      `会社のルールの設定ファイルではありません。format は "${ruleSettingsFormat}"、version は ${ruleSettingsVersion} にしてください。データの書き出しで作ったファイルは、データの管理のタブで読み込んでください。`,
    );
  }
  const unknown = Object.keys(parsed).filter(
    (key) =>
      key !== "format" &&
      key !== "version" &&
      !itemNames.includes(key as RuleItem),
  );
  if (unknown.length > 0) {
    fail(
      `設定ファイルに、読み込めない項目があります：${unknown.join("、")}。書ける項目は ${itemNames.join("、")} です。`,
    );
  }
  const settings = () => dependencies.repositories.settings.get();
  const changed: RuleItem[] = [];
  const apply = (item: RuleItem, isSame: boolean, save: () => unknown) => {
    if (parsed[item] === undefined || isSame) return;
    if (save() !== false) changed.push(item);
  };
  if (parsed.calendar !== undefined) {
    const calendar = calendarOf(parsed.calendar);
    apply("calendar", same(calendar, settings().calendar), () =>
      saveCalendar(dependencies, given, calendar, note),
    );
  }
  if (parsed.leaveTypes !== undefined) {
    const leaveTypes = leaveTypesOf(parsed.leaveTypes);
    apply("leaveTypes", same(leaveTypes, settings().leaveTypes), () =>
      saveLeaveTypes(dependencies, given, leaveTypes, note),
    );
  }
  if (parsed.overtimeAgreement !== undefined) {
    const agreement = agreementOf(parsed.overtimeAgreement);
    apply(
      "overtimeAgreement",
      same(agreement, settings().overtimeAgreement),
      () => saveOvertimeAgreement(dependencies, given, agreement, note),
    );
  }
  if (parsed.closingDay !== undefined) {
    const day = parsed.closingDay;
    if (day !== null && typeof day !== "number") {
      fail(
        "締め日（closingDay）は1から28の数で、月末締めは null で書いてください。",
      );
    }
    const closingDay = day === null ? undefined : (day as number);
    apply("closingDay", closingDay === settings().closingDay, () =>
      saveClosingDay(dependencies, given, closingDay, note),
    );
  }
  if (parsed.closedPayrollExportOnly !== undefined) {
    const only = parsed.closedPayrollExportOnly;
    if (typeof only !== "boolean") {
      fail(
        "給与向けのCSVの書き出しの決まり（closedPayrollExportOnly）は true か false で書いてください。",
      );
    }
    apply("closedPayrollExportOnly", false, () =>
      saveClosedPayrollExportOnly(dependencies, given, only as boolean, note),
    );
  }
  if (parsed.restIntervalMinutes !== undefined) {
    const minutes = parsed.restIntervalMinutes;
    if (typeof minutes !== "number") {
      fail(
        "勤務間インターバル（restIntervalMinutes）は分の数で書いてください。",
      );
    }
    apply("restIntervalMinutes", false, () =>
      saveRestInterval(dependencies, given, minutes as number, note),
    );
  }
  return changed.map((item) => ruleSettingsItems[item]);
}
