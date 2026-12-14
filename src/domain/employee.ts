import type { AttendanceRate } from "./leave";
import type { Role } from "./role";

export type EmployeeId = string;

export type Employee = Readonly<{
  id: EmployeeId;
  name: string;
  department: string;
  managerId: EmployeeId | undefined;
  /** 上長が不在の時に代わりに承認する人。上長ごとに1人（業務要件の回答、0045） */
  delegateId: EmployeeId | undefined;
  roles: readonly Role[];
  hireDate: string;
  /** 退職日。この日の翌日からログインできない。要件 H-01 */
  retireDate?: string | undefined;
  /** 今の勤務形態。workStyleChanges が無い時や、最初の変更の前に使う */
  workStyleId: string;
  /**
   * 勤務形態の変更を、適用日つきで残す。要件 B-09
   * 適用日は締めの期間の初日に限る。1つの期間の中では勤務形態を変えない（AC-B11）
   */
  workStyleChanges?: readonly WorkStyleChange[] | undefined;
  /** 人事・労務が入れた、基準日ごとの出勤率。要件 E-11 */
  attendanceRates?: readonly AttendanceRate[] | undefined;
}>;

export type WorkStyleChange = Readonly<{ from: string; workStyleId: string }>;

/** その日に使う勤務形態。適用日がその日以前で、いちばん新しい変更を使う */
export function workStyleIdOn(employee: Employee, date: string) {
  const applied = (employee.workStyleChanges ?? [])
    .filter(({ from }) => from <= date)
    .toSorted((a, b) => a.from.localeCompare(b.from))
    .at(-1);
  return applied?.workStyleId ?? employee.workStyleId;
}

/** その日に在籍しているか。入社日から退職日まで */
export function isEmployedOn(employee: Employee, date: string) {
  return (
    employee.hireDate <= date &&
    (employee.retireDate === undefined || date <= employee.retireDate)
  );
}

/** 退職日を過ぎているか。退職日の翌日から true。要件 H-01、受け入れ基準 AC-H03 */
export function hasRetiredBy(employee: Employee, date: string) {
  return employee.retireDate !== undefined && employee.retireDate < date;
}

/** 期間の中に、1日でも在籍している日があるか。両端の日を含む */
export function isEmployedDuring(
  employee: Employee,
  period: Readonly<{ first: string; last: string }>,
) {
  return (
    isEmployedOn(employee, period.first) ||
    isEmployedOn(employee, period.last) ||
    (period.first <= employee.hireDate && employee.hireDate <= period.last)
  );
}
