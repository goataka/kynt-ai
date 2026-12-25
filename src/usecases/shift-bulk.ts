import { addDays, DayType } from "../domain/calendar";
import { closingPeriodOf, monthOfDate } from "../domain/closing";
import type { Employee } from "../domain/employee";
import {
  minorShiftProblemsOf,
  patternNightMinutesOf,
} from "../domain/minor-worker";
import { nightStreakDaysToWarn } from "../domain/night";
import {
  plannedRestShortagesOf,
  restIntervalOf,
} from "../domain/rest-interval";
import type { ShiftPattern } from "../domain/work-style";
import type { Dependencies } from "./dependencies";
import { styleIdForDate } from "./shift-assignments";
import {
  isAssignableOn,
  planShiftMonth,
  shiftEmployeesFor,
  shiftMonthOf,
  ShiftRuleError,
} from "./shifts";
import { personalDayTypeFor } from "./substitute-holiday";
import { shiftPatternOn, workStyleOf } from "./timesheet";

/**
 * シフトを組む時点の注意。日ごとに、休息の不足、18歳未満でさせられない労働、法定休日、連続の夜勤を返す
 * 1日ずつ入れる時と、まとめて入れる前の確かめで同じ注意を出す。要件 C-12、F-08、F-10、AC-B41
 * 保存は止めない（休息は努力義務、連続の夜勤は指針の目安、18歳未満は例外を組む人が確かめる）
 */
export function shiftPlanWarningsOf(
  dependencies: Dependencies,
  employee: Employee,
  month: string,
  patternIds: Readonly<Record<string, string>>,
): ReadonlyMap<string, readonly string[]> {
  const { period, patterns, days } = shiftMonthOf(
    dependencies,
    employee,
    month,
  );
  const patternOf = (date: string): ShiftPattern | undefined =>
    patterns.find(({ id }) => id === patternIds[date]);
  const warnings = new Map<string, string[]>();
  const add = (date: string, text: string) =>
    warnings.set(date, [...(warnings.get(date) ?? []), text]);
  const { closingDay } = dependencies.repositories.settings.get();
  // 月の初日は、前の月の最後の日の割り当て（前の月の勤務形態のパターン）からも測る（D-067）
  const dayBefore = addDays(period.first, -1);
  const before = shiftPatternOn(
    dependencies,
    employee,
    workStyleOf(
      dependencies,
      employee,
      closingPeriodOf(monthOfDate(dayBefore, closingDay), closingDay).first,
    ),
    dayBefore,
  );
  const dates = days.map(({ date }) => date);
  const restInterval = restIntervalOf(dependencies.repositories.settings.get());
  plannedRestShortagesOf(
    [dayBefore, ...dates],
    (date) => (date === dayBefore ? before : patternOf(date)),
    restInterval,
  ).forEach((_, date) => add(date, "休息の不足"));
  const dayTypeOf = personalDayTypeFor(dependencies, employee.id, [], {
    employee,
    assignedOf: (date) => (patternIds[date] ?? "") !== "",
  });
  minorShiftProblemsOf(
    employee,
    dates.map((date) => ({
      date,
      pattern: patternOf(date),
      legalHoliday: dayTypeOf(date) === DayType.legalHoliday,
    })),
  ).forEach((problems, date) =>
    problems.forEach((problem) => add(date, `18歳未満の${problem}`)),
  );
  dates
    .filter(
      (date) =>
        patternOf(date) !== undefined &&
        dayTypeOf(date) === DayType.legalHoliday,
    )
    .forEach((date) => add(date, "法定休日"));
  // 深夜にかかる勤務パターンが3日続いた日。看護協会の指針の目安（AC-F24 と同じ日数）
  let streak = 0;
  dates.forEach((date) => {
    const pattern = patternOf(date);
    streak = pattern && patternNightMinutesOf(pattern) > 0 ? streak + 1 : 0;
    if (streak >= nightStreakDaysToWarn) add(date, `連続の夜勤${streak}日目`);
  });
  return warnings;
}

export type BulkTarget = Readonly<{
  employee: Employee;
  /** 入れられない時の理由。入れられる時は undefined */
  reason: string | undefined;
  /** 変わる日の数と、そのうち入っている割り当てを変える日の数 */
  changed: number;
  overwritten: number;
  /** 在籍していない日、休業などの日で、入れない日 */
  skipped: readonly string[];
  /** 注意の出る日と中身 */
  warnings: ReadonlyMap<string, readonly string[]>;
  /** その人に入れる割り当て。入れない日を除いたもの */
  patternIds: Readonly<Record<string, string>>;
}>;

/**
 * 1人のシフトの割り当てを、ほかの人にもまとめて入れる前の確かめ。要件 B-02、AC-B40
 * - 同じ勤務形態の人だけに入れる。勤務パターンの番号は勤務形態ごとなので、違う勤務形態に入れると別のパターンに読み替わる（D-067）
 * - 在籍していない日と休業などの日は入れず、入れない日として示す
 * - 締めた月、変形の総枠と期限は、1人ずつの保存と同じ確かめ（planShiftMonth）で見て、理由を示す
 * - 入っている割り当てを変える日の数と、注意の出る日を、入れる前に示す
 */
export function shiftBulkPreviewOf(
  dependencies: Dependencies,
  actor: Employee,
  source: Employee,
  month: string,
  patternIds: Readonly<Record<string, string>>,
  targetIds: readonly string[],
): BulkTarget[] {
  const { period } = shiftMonthOf(dependencies, source, month);
  const sourceStyleId = styleIdForDate(dependencies, source, period.first);
  const candidates = shiftEmployeesFor(dependencies, actor, month);
  return targetIds.flatMap((id): BulkTarget[] => {
    const employee = candidates.find((e) => e.id === id);
    if (!employee) return [];
    const empty: Omit<BulkTarget, "reason"> = {
      employee,
      changed: 0,
      overwritten: 0,
      skipped: [],
      warnings: new Map(),
      patternIds: {},
    };
    const styleId = styleIdForDate(dependencies, employee, period.first);
    if (styleId !== sourceStyleId) {
      return [
        {
          ...empty,
          reason: `勤務形態が${source.name}さんと違うので入れられません。`,
        },
      ];
    }
    const skipped = Object.entries(patternIds)
      .filter(
        ([date, value]) => value !== "" && !isAssignableOn(employee, date),
      )
      .map(([date]) => date);
    const own = Object.fromEntries(
      Object.entries(patternIds).filter(([date]) => !skipped.includes(date)),
    );
    try {
      const { changes } = planShiftMonth(dependencies, actor, {
        employeeId: employee.id,
        month,
        patternIds: own,
      });
      return [
        {
          employee,
          reason: undefined,
          changed: changes.length,
          overwritten: changes.filter(({ before }) => before !== "").length,
          skipped,
          warnings: shiftPlanWarningsOf(dependencies, employee, month, own),
          patternIds: own,
        },
      ];
    } catch (error) {
      if (!(error instanceof ShiftRuleError)) throw error;
      return [
        {
          ...empty,
          skipped,
          reason: error.message,
        },
      ];
    }
  });
}
