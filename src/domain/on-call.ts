import type { EmployeeId } from "./employee";

/**
 * オンコールの待機の日。呼び出しに備えて待機する日を、人と日で1件残す。要件 B-11、受け入れ基準 AC-B38
 * 待機そのものは労働時間に数えない。呼び出されて働いた時間は、打刻で労働時間に数える
 * 待機の間に労働から離れることが保障されていない時（呼び出しが多い、すぐに着くことを求める、行動が強く制限される）は、待機も労働時間になりうる。
 * その判断は会社が行い、この記録は手当の元と、待機した日を後から確かめるためのもの。対応表 L-64
 */
export type OnCallDuty = Readonly<{
  /** `${employeeId}:${date}` */
  id: string;
  employeeId: EmployeeId;
  /** 待機する日。YYYY-MM-DD。夜をまたぐ待機は、始まる日で残す */
  date: string;
}>;

export const onCallIdOf = (employeeId: EmployeeId, date: string) =>
  `${employeeId}:${date}`;
