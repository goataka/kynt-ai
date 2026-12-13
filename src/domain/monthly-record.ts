import type { EmployeeId } from "./employee";
import type { MonthlyOvertime } from "./overtime-agreement";

/**
 * 移行した月の合計。このシステムを使う前の月の時間を、36協定の年の累計と平均に使う
 * その月に記録があれば、打刻からの計算より先に使う
 */
export type MonthlyRecord = MonthlyOvertime &
  Readonly<{
    id: string;
    employeeId: EmployeeId;
  }>;

export const monthlyRecordIdOf = (employeeId: EmployeeId, month: string) =>
  `${employeeId}-${month}`;
