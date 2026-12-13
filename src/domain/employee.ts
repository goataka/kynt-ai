import type { Role } from "./role";

export type EmployeeId = string;

export type Employee = Readonly<{
  id: EmployeeId;
  name: string;
  department: string;
  managerId: EmployeeId | undefined;
  roles: readonly Role[];
  hireDate: string;
}>;
