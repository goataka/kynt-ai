import type { AuditLog } from "../domain/audit-log";
import type { Employee, EmployeeId } from "../domain/employee";
import type { Punch } from "../domain/punch";
import type { AttendanceRequest } from "../domain/request";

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

/** 申請は状態が変わるため上書きで保存する。変更の経過は監査ログに残す */
export type RequestRepository = Readonly<{
  save: (request: AttendanceRequest) => void;
  list: () => readonly AttendanceRequest[];
}>;

export type Repositories = Readonly<{
  employees: EmployeeRepository;
  punches: PunchRepository;
  auditLogs: AuditLogRepository;
  requests: RequestRepository;
}>;
