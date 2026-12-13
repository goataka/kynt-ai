import type { Role } from "./role";

export type EmployeeId = string;

export type Employee = Readonly<{
  id: EmployeeId;
  name: string;
  department: string;
  managerId: EmployeeId | undefined;
  /** 上長が不在の時に代わりに承認する人。暫定：上長ごとに1人 */
  delegateId: EmployeeId | undefined;
  roles: readonly Role[];
  hireDate: string;
  /** 退職日。この日の翌日からログインできない。要件 H-01 */
  retireDate?: string | undefined;
  workStyleId: string;
}>;

/** その日に在籍しているか。入社日から退職日まで */
export function isEmployedOn(employee: Employee, date: string) {
  return (
    employee.hireDate <= date &&
    (employee.retireDate === undefined || date <= employee.retireDate)
  );
}
