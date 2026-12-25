import type { EmployeeId } from "./employee";

/**
 * 欠勤と決めた日。勤務表の記録なし（出勤日に打刻も休暇も無い過ぎた日）のうち、本人か上長、人事・労務が欠勤と決めた日を、人と日で1件残す。
 * 給与向けの集計の欠勤日数は、この日だけを数える。打刻を忘れただけの日を欠勤の控除に回さないため（賃金の全額払い、労働基準法第24条）。
 * 要件 A-10、受け入れ基準 AC-A17、対応表 L-61
 */
export type AbsenceDecision = Readonly<{
  /** `${employeeId}:${date}` */
  id: string;
  employeeId: EmployeeId;
  /** 欠勤と決めた日。YYYY-MM-DD */
  date: string;
  /** 決めた人 */
  decidedBy: EmployeeId;
  /** 決めた時刻。ISO 8601 */
  decidedAt: string;
}>;

export const absenceDecisionIdOf = (employeeId: EmployeeId, date: string) =>
  `${employeeId}:${date}`;
