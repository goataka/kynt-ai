import type { EmployeeId } from "./employee";

/**
 * 医師の面接指導の申出。月80時間を超えた人が申し出て、人事・労務が受け付ける。要件 F-09
 * 労働安全衛生法第66条の8、労働安全衛生規則第52条の3。法令と機能の対応表の L-42
 * 日付だけを持つ。面接の結果、疲労の様子、病名などの心身の状態の情報は持たない。結果は会社が別に記録して保存する
 */
export type HealthInterviewRequest = Readonly<{
  /** 人と月で1件。`${employeeId}:${month}` */
  id: string;
  employeeId: EmployeeId;
  /** 80時間を超えた月。YYYY-MM。締めの期間で数える */
  month: string;
  /** 申し出た日。YYYY-MM-DD */
  requestedOn: string;
  /** 人事・労務が受け付けた日。YYYY-MM-DD。受け付けるまでは無い */
  acceptedOn?: string | undefined;
  acceptedById?: EmployeeId | undefined;
}>;

export const healthInterviewIdOf = (employeeId: EmployeeId, month: string) =>
  `${employeeId}:${month}`;
