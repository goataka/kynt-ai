import { toBusinessDate } from "../domain/business-date";
import { hasRetiredBy, type EmployeeId } from "../domain/employee";
import type { Dependencies } from "./dependencies";

/** 退職日を過ぎた人の操作を断る。要件 H-01、受け入れ基準 AC-H03 */
export class RetiredEmployeeError extends Error {
  constructor(retireDate: string, action: string) {
    super(`${retireDate}に退職しているため、${action}できません。`);
    this.name = "RetiredEmployeeError";
  }
}

/** 退職日の翌日以後なら断る。登録されていない番号は、ここでは見ない */
export function assertNotRetired(
  dependencies: Dependencies,
  employeeId: EmployeeId,
  action: string,
) {
  const employee = dependencies.repositories.employees
    .list()
    .find(({ id }) => id === employeeId);
  if (
    employee?.retireDate !== undefined &&
    hasRetiredBy(employee, toBusinessDate(dependencies.now()))
  ) {
    throw new RetiredEmployeeError(employee.retireDate, action);
  }
}
