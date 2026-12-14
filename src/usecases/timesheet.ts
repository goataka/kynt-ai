import { workStyleIdOn, type Employee } from "../domain/employee";
import { calculateMonth } from "../domain/time-calculation";
import { groupByWorkDate } from "../domain/work-time";
import {
  WorkStyleKind,
  usesPatterns,
  type WorkStyle,
} from "../domain/work-style";
import { styleWithPattern, variableDayTypeOf } from "../domain/shift";
import { closingPeriodOf, isWithin } from "../domain/closing";
import { effectivePunchesOf, punchHistoryOf } from "./attendance";
import { takenLeavesOf } from "./leave";
import type { Dependencies } from "./dependencies";
import { personalDayTypeFor } from "./substitute-holiday";

/** 勤務形態が見つからない時（読み込んだデータの欠けなど）は、9時から18時の固定時間として計算する */
export const fallbackWorkStyle: WorkStyle = {
  id: "fallback",
  name: "固定時間（既定）",
  kind: WorkStyleKind.fixed,
  scheduledMinutes: 8 * 60,
  deemedMinutes: 0,
};

/** その日に使う勤務形態。要件 B-09 */
export function workStyleOf(
  dependencies: Dependencies,
  employee: Employee,
  date: string,
) {
  const id = workStyleIdOn(employee, date);
  return (
    dependencies.repositories.workStyles
      .list()
      .find((style) => style.id === id) ?? fallbackWorkStyle
  );
}

/** シフトと1か月単位の変形の人の、その日に割り当てた勤務パターン。要件 B-02、B-07 */
export function shiftPatternOn(
  dependencies: Dependencies,
  employee: Employee,
  style: WorkStyle,
  date: string,
) {
  if (!usesPatterns(style.kind)) return undefined;
  const assignment = dependencies.repositories.shiftAssignments
    .listByEmployee(employee.id)
    .find((a) => a.date === date);
  return style.patterns?.find(({ id }) => id === assignment?.patternId);
}

/** 1か月単位の変形の、勤務パターンを割り当てていない日の勤務形態。所定は0 */
const unassignedVariableStyle = (style: WorkStyle): WorkStyle => ({
  ...style,
  scheduledMinutes: 0,
  startTime: undefined,
  endTime: undefined,
  breakMinutes: undefined,
});

/** その月の分の勤務表。締め日の設定で期間を決める。承認された打刻修正を反映して計算する。承認された休暇も返す */
export function monthlyTimesheetOf(
  dependencies: Dependencies,
  employee: Employee,
  month: string,
) {
  const { closingDay } = dependencies.repositories.settings.get();
  const period = closingPeriodOf(month, closingDay);
  // 勤務形態の変更は締めの期間の初日からなので、期間の初日の勤務形態で計算する
  const style = workStyleOf(dependencies, employee, period.first);
  const patternOn = (date: string) =>
    shiftPatternOn(dependencies, employee, style, date);
  const styleOn = (date: string) => {
    const pattern = patternOn(date);
    // 1か月単位の変形は、割り当ての無い日の所定を0にする。要件 B-07
    if (!pattern && style.kind === WorkStyleKind.variableMonthly) {
      return unassignedVariableStyle(style);
    }
    return styleWithPattern(style, pattern);
  };
  // 振替のある人は、会社の暦に承認された振替を重ねる。要件 D-09
  const calendarDayTypeOf = personalDayTypeFor(dependencies, employee.id);
  const punchesByDate = groupByWorkDate(
    effectivePunchesOf(dependencies, employee.id),
  );
  const result = calculateMonth({
    month,
    period,
    style,
    styleOn,
    dayTypeOf:
      style.kind === WorkStyleKind.variableMonthly
        ? variableDayTypeOf(
            calendarDayTypeOf,
            (date) => patternOn(date) !== undefined,
          )
        : calendarDayTypeOf,
    punchesOf: (date) => punchesByDate.get(date) ?? [],
    now: dependencies.now().toISOString(),
  });
  const leaves = takenLeavesOf(dependencies, employee.id).filter((leave) =>
    isWithin(leave.date, period),
  );
  const requests = dependencies.repositories.requests
    .list()
    .filter(
      (r) => r.applicantId === employee.id && isWithin(r.targetDate, period),
    );
  const history = punchHistoryOf(dependencies, employee.id, period);
  return {
    style,
    styleOn,
    patternOn,
    period,
    result,
    punchesByDate,
    leaves,
    requests,
    history,
  };
}
