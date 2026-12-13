import { closingPeriodOf } from "../domain/closing";
import { isEmployedDuring, type Employee } from "../domain/employee";
import { annualLeaveTypeId, leaveDaysOf } from "../domain/leave";
import { actorOf } from "./actor";
import { toCsv } from "./csv";
import type { Dependencies } from "./dependencies";
import { monthlyTimesheetOf } from "./timesheet";

export class PayrollRuleError extends Error {}

/** 給与向けのCSVの1行。時間は分の整数。受け入れ基準 AC-G04 */
export type PayrollRow = Readonly<{
  employeeId: string;
  name: string;
  month: string;
  workDays: number;
  actualMinutes: number;
  scheduledExcessMinutes: number;
  legalOvertimeMinutes: number;
  overSixtyHoursMinutes: number;
  nightMinutes: number;
  legalHolidayMinutes: number;
  scheduledHolidayMinutes: number;
  annualLeaveDays: number;
}>;

/** CSVの列。見出しと値の取り出し方 */
export const payrollColumns: readonly (readonly [string, keyof PayrollRow])[] =
  [
    ["従業員番号", "employeeId"],
    ["氏名", "name"],
    ["対象月", "month"],
    ["出勤日数", "workDays"],
    ["実労働", "actualMinutes"],
    ["所定外", "scheduledExcessMinutes"],
    ["法定外", "legalOvertimeMinutes"],
    ["うち60時間超", "overSixtyHoursMinutes"],
    ["深夜", "nightMinutes"],
    ["法定休日", "legalHolidayMinutes"],
    ["所定休日", "scheduledHolidayMinutes"],
    ["有休取得日数", "annualLeaveDays"],
  ];

/** 給与向けの集計を見られる人。人事・労務とシステム管理者。要件 G-03 */
export const canExportPayroll = (user: Employee) =>
  user.roles.includes("hr") || user.roles.includes("admin");

/**
 * その月の分の、給与向けの集計。法令と機能の対応表 L-20（賃金台帳の元）
 * その月の分の期間に1日でも在籍した人だけを出す。入社の前と退職の後の月は出さない
 */
export function payrollRowsOf(
  dependencies: Dependencies,
  given: Employee,
  month: string,
): PayrollRow[] {
  const actor = actorOf(dependencies, given.id, "給与向けの集計を出すことが");
  if (!canExportPayroll(actor)) {
    throw new PayrollRuleError(
      "給与向けの集計を出せるのは、人事・労務とシステム管理者です。",
    );
  }
  const { closingDay } = dependencies.repositories.settings.get();
  const period = closingPeriodOf(month, closingDay);
  return dependencies.repositories.employees
    .list()
    .filter((employee) => isEmployedDuring(employee, period))
    .toSorted((a, b) => a.id.localeCompare(b.id))
    .map((employee) => {
      const { result, leaves } = monthlyTimesheetOf(
        dependencies,
        employee,
        month,
      );
      return {
        employeeId: employee.id,
        name: employee.name,
        month,
        workDays: result.workDays,
        actualMinutes: result.actualMinutes,
        scheduledExcessMinutes: result.scheduledExcessMinutes,
        legalOvertimeMinutes: result.legalOvertimeMinutes,
        overSixtyHoursMinutes: result.overSixtyHoursMinutes,
        nightMinutes: result.nightMinutes,
        legalHolidayMinutes: result.legalHolidayMinutes,
        scheduledHolidayMinutes: result.scheduledHolidayMinutes,
        annualLeaveDays: leaves
          .filter((leave) => leave.typeId === annualLeaveTypeId)
          .reduce((sum, leave) => sum + leaveDaysOf(leave.unit), 0),
      };
    });
}

/** 給与向けのCSV。暫定：給与計算ソフトの形式（要件 G-05）は後に回す */
export function toPayrollCsv(rows: readonly PayrollRow[]) {
  return toCsv([
    payrollColumns.map(([label]) => label),
    ...rows.map((row) => payrollColumns.map(([, key]) => row[key])),
  ]);
}
