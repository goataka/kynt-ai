import type { Employee } from "../domain/employee";
import { annualLeaveTypeId, leaveDaysOf } from "../domain/leave";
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

/** その月の分の、全員の給与向けの集計。法令と機能の対応表 L-20（賃金台帳の元） */
export function payrollRowsOf(
  dependencies: Dependencies,
  actor: Employee,
  month: string,
): PayrollRow[] {
  if (!canExportPayroll(actor)) {
    throw new PayrollRuleError(
      "給与向けの集計を出せるのは、人事・労務とシステム管理者です。",
    );
  }
  return dependencies.repositories.employees
    .list()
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

/** CSVの1つの値。カンマ、引用符、改行を含む時は引用符で囲む */
function csvCell(value: string | number) {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/**
 * 給与向けのCSV。表計算ソフトで文字化けしないよう、先頭にBOMを付け、改行はCRLF
 * 暫定：文字コードはUTF-8。給与計算ソフトの形式（要件 G-05）は後に回す
 */
export function toPayrollCsv(rows: readonly PayrollRow[]) {
  const lines = [
    payrollColumns.map(([label]) => label),
    ...rows.map((row) => payrollColumns.map(([, key]) => row[key])),
  ].map((cells) => cells.map(csvCell).join(","));
  return `﻿${lines.join("\r\n")}\r\n`;
}
