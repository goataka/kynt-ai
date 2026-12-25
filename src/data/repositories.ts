import type { AuditLog } from "../domain/audit-log";
import type { Employee, EmployeeId } from "../domain/employee";
import type { Punch } from "../domain/punch";
import type { AttendanceRequest } from "../domain/request";
import type { Credential } from "../domain/credential";
import type { CompanySettings } from "../domain/company-settings";
import type { WorkStyle } from "../domain/work-style";
import type { MonthlyRecord } from "../domain/monthly-record";
import type { MonthlyClose } from "../domain/monthly-close";
import type { ShiftAssignment } from "../domain/shift";
import type { HealthInterviewRequest } from "../domain/health-interview";
import type { HealthMeasureRecord } from "../domain/health-measure";
import type { AbsenceDecision } from "../domain/absence-decision";
import type { OnCallDuty } from "../domain/on-call";
import type { PcLog } from "../domain/pc-log";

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

export type WorkStyleRepository = Readonly<{
  save: (workStyle: WorkStyle) => void;
  list: () => readonly WorkStyle[];
}>;

/** 会社の設定。保存が無い時は既定の値を返す */
export type SettingsRepository = Readonly<{
  save: (settings: CompanySettings) => void;
  get: () => CompanySettings;
}>;

export type CredentialRepository = Readonly<{
  save: (credential: Credential) => void;
  find: (employeeId: EmployeeId) => Credential | undefined;
}>;

/** 移行した月の合計。同じ人と月は上書きする */
export type MonthlyRecordRepository = Readonly<{
  save: (record: MonthlyRecord) => void;
  listByEmployee: (employeeId: EmployeeId) => readonly MonthlyRecord[];
}>;

/** 月の締めの状態。同じ人と月は上書きする */
export type MonthlyCloseRepository = Readonly<{
  save: (close: MonthlyClose) => void;
  find: (employeeId: EmployeeId, month: string) => MonthlyClose | undefined;
  list: () => readonly MonthlyClose[];
}>;

/** シフトの割り当て。同じ人と日は上書きする。外すと消える。変更の経過は監査ログに残す */
export type ShiftAssignmentRepository = Readonly<{
  save: (assignment: ShiftAssignment) => void;
  remove: (id: string) => void;
  listByEmployee: (employeeId: EmployeeId) => readonly ShiftAssignment[];
}>;

/** 医師の面接指導の申出。同じ人と月は上書きする。要件 F-13 */
/** オンコールの待機の日。人と日で1件。要件 B-11 */
export type OnCallDutyRepository = Readonly<{
  save: (duty: OnCallDuty) => void;
  remove: (id: string) => void;
  listByEmployee: (employeeId: string) => readonly OnCallDuty[];
}>;

/** 欠勤と決めた日。人と日で1件。要件 A-10、AC-A17 */
export type AbsenceDecisionRepository = Readonly<{
  save: (decision: AbsenceDecision) => void;
  remove: (id: string) => void;
  listByEmployee: (employeeId: string) => readonly AbsenceDecision[];
}>;

/** 裁量労働の人の健康・福祉確保措置の記録。足すだけで、消さない。要件 C-13 */
export type HealthMeasureRepository = Readonly<{
  save: (record: HealthMeasureRecord) => void;
  list: () => readonly HealthMeasureRecord[];
}>;

export type HealthInterviewRequestRepository = Readonly<{
  save: (request: HealthInterviewRequest) => void;
  list: () => readonly HealthInterviewRequest[];
}>;

/** パソコンの使用時間の記録。同じ人と日は上書きする。要件 A-08 */
export type PcLogRepository = Readonly<{
  save: (log: PcLog) => void;
  listByEmployee: (employeeId: EmployeeId) => readonly PcLog[];
}>;

export type Repositories = Readonly<{
  employees: EmployeeRepository;
  punches: PunchRepository;
  auditLogs: AuditLogRepository;
  requests: RequestRepository;
  workStyles: WorkStyleRepository;
  settings: SettingsRepository;
  credentials: CredentialRepository;
  monthlyRecords: MonthlyRecordRepository;
  monthlyCloses: MonthlyCloseRepository;
  shiftAssignments: ShiftAssignmentRepository;
  healthInterviewRequests: HealthInterviewRequestRepository;
  healthMeasures: HealthMeasureRepository;
  onCallDuties: OnCallDutyRepository;
  absenceDecisions: AbsenceDecisionRepository;
  pcLogs: PcLogRepository;
}>;
