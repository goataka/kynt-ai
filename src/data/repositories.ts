import type { AuditLog } from "../domain/audit-log";
import type { Employee, EmployeeId } from "../domain/employee";
import type { Punch } from "../domain/punch";

export type EmployeeRepository = Readonly<{
  list: () => readonly Employee[];
  save: (employee: Employee) => void;
}>;

/** 打刻は追記だけを許し、変更と削除の関数を持たない */
export type PunchRepository = Readonly<{
  append: (punch: Punch) => void;
  listByEmployee: (employeeId: EmployeeId) => readonly Punch[];
}>;

/** 監査ログは追記だけを許し、変更と削除の関数を持たない */
export type AuditLogRepository = Readonly<{
  append: (log: AuditLog) => void;
  list: () => readonly AuditLog[];
}>;

export type Repositories = Readonly<{
  employees: EmployeeRepository;
  punches: PunchRepository;
  auditLogs: AuditLogRepository;
}>;
