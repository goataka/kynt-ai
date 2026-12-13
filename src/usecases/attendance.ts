import type { EmployeeId } from "../domain/employee";
import { toBusinessDate } from "../domain/business-date";
import { isWithin, type Period } from "../domain/closing";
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

/** 期間の打刻の履歴。元の打刻と打刻修正の申請を、日本の日付で期間に絞る */
export function punchHistoryOf(
  dependencies: Dependencies,
  employeeId: EmployeeId,
  period: Period,
) {
  const { punches, requests } = dependencies.repositories;
  return punchHistory(
    employeeId,
    punches.listByEmployee(employeeId),
    requests.list(),
  ).filter((entry) => isWithin(toBusinessDate(entry.punchedAt), period));
}
