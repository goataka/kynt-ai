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
  workStyleId: string;
}>;
