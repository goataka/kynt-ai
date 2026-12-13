import { dayTypeOf } from "../domain/calendar";
import type { Employee } from "../domain/employee";
import { calculateMonth } from "../domain/time-calculation";
import { groupByWorkDate } from "../domain/work-time";
import { WorkStyleKind, type WorkStyle } from "../domain/work-style";
import { toBusinessDate } from "../domain/business-date";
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

export function workStyleOf(dependencies: Dependencies, employee: Employee) {
  return (
    dependencies.repositories.workStyles
      .list()
      .find((style) => style.id === employee.workStyleId) ?? fallbackWorkStyle
  );
}

/** その月の勤務表。承認された打刻修正を反映して計算する。承認された休暇も返す */
export function monthlyTimesheetOf(
  dependencies: Dependencies,
  employee: Employee,
  month: string,
) {
  const { calendar } = dependencies.repositories.settings.get();
  const style = workStyleOf(dependencies, employee);
  const punchesByDate = groupByWorkDate(
    effectivePunchesOf(dependencies, employee.id),
  );
  const result = calculateMonth({
    month,
    style,
    dayTypeOf: (date) => dayTypeOf(date, calendar),
    punchesOf: (date) => punchesByDate.get(date) ?? [],
    today: toBusinessDate(dependencies.now()),
  });
  const leaves = takenLeavesOf(dependencies, employee.id).filter((leave) =>
    leave.date.startsWith(month),
  );
  const requests = dependencies.repositories.requests
    .list()
    .filter(
      (r) => r.applicantId === employee.id && r.targetDate.startsWith(month),
    );
  const history = punchHistoryOf(dependencies, employee.id, month);
  return { style, result, punchesByDate, leaves, requests, history };
}
