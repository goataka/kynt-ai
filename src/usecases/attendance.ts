import type { EmployeeId } from "../domain/employee";
import { effectivePunches } from "../domain/effective-punches";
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
