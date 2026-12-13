import { dayTypeOf } from "../domain/calendar";
import { workStyleIdOn, type Employee } from "../domain/employee";
import { calculateMonth } from "../domain/time-calculation";
import { groupByWorkDate } from "../domain/work-time";
import { WorkStyleKind, type WorkStyle } from "../domain/work-style";
import { styleWithPattern } from "../domain/shift";
import { toBusinessDate } from "../domain/business-date";
import { closingPeriodOf, isWithin } from "../domain/closing";
import { effectivePunchesOf, punchHistoryOf } from "./attendance";
import { takenLeavesOf } from "./leave";
import type { Dependencies } from "./dependencies";

/** 暫定：勤務形態が見つからない時は、9時から18時の固定時間として計算する */
export const fallbackWorkStyle: WorkStyle = {
  id: "fallback",
  name: "固定時間（仮）",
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

/** シフトの人の、その日に割り当てた勤務パターン。要件 B-02 */
export function shiftPatternOn(
  dependencies: Dependencies,
  employee: Employee,
  style: WorkStyle,
  date: string,
) {
  if (style.kind !== WorkStyleKind.shift) return undefined;
  const assignment = dependencies.repositories.shiftAssignments
    .listByEmployee(employee.id)
    .find((a) => a.date === date);
  return style.patterns?.find(({ id }) => id === assignment?.patternId);
}

/** その月の分の勤務表。締め日の設定で期間を決める。承認された打刻修正を反映して計算する。承認された休暇も返す */
export function monthlyTimesheetOf(
  dependencies: Dependencies,
  employee: Employee,
  month: string,
) {
  const { calendar, closingDay } = dependencies.repositories.settings.get();
  const period = closingPeriodOf(month, closingDay);
  // 勤務形態の変更は締めの期間の初日からなので、期間の初日の勤務形態で計算する
  const style = workStyleOf(dependencies, employee, period.first);
  const patternOn = (date: string) =>
    shiftPatternOn(dependencies, employee, style, date);
  const styleOn = (date: string) => styleWithPattern(style, patternOn(date));
  const punchesByDate = groupByWorkDate(
    effectivePunchesOf(dependencies, employee.id),
  );
  const result = calculateMonth({
    month,
    period,
    style,
    styleOn,
    dayTypeOf: (date) => dayTypeOf(date, calendar),
    punchesOf: (date) => punchesByDate.get(date) ?? [],
    today: toBusinessDate(dependencies.now()),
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
