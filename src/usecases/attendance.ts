import type { EmployeeId } from "../domain/employee";
import { toBusinessDate } from "../domain/business-date";
import { effectivePunches, punchHistory } from "../domain/effective-punches";
import type { Dependencies } from "./dependencies";

/** 元の打刻に、承認された打刻修正を重ねた打刻 */
export function effectivePunchesOf(
  dependencies: Dependencies,
  employeeId: EmployeeId,
) {
  const { punches, requests } = dependencies.repositories;
  return effectivePunches(
    employeeId,
    punches.listByEmployee(employeeId),
    requests.list(),
  );
}

/** その月の打刻の履歴。元の打刻と打刻修正の申請を、日本の日付で月に絞る */
export function punchHistoryOf(
  dependencies: Dependencies,
  employeeId: EmployeeId,
  month: string,
) {
  const { punches, requests } = dependencies.repositories;
  return punchHistory(
    employeeId,
    punches.listByEmployee(employeeId),
    requests.list(),
  ).filter((entry) => toBusinessDate(entry.punchedAt).startsWith(month));
}
