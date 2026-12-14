import { closingPeriodOf } from "../domain/closing";
import { isEmployedDuring, type Employee } from "../domain/employee";
import { annualLeaveTypeId, leaveDaysOf } from "../domain/leave";
import { actorOf } from "./actor";
import { CloseStage } from "../domain/monthly-close";
import { toCsv } from "./csv";
import type { Dependencies } from "./dependencies";
import { closeStageOf } from "./monthly-close";
import { monthlyTardinessOf } from "./tardiness";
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
  /** 遅刻、早退、欠勤。要件 A-10、受け入れ基準 AC-A07 */
  lateCount: number;
  lateMinutes: number;
  earlyCount: number;
  earlyMinutes: number;
  absentDays: number;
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
    ["遅刻回数", "lateCount"],
    ["遅刻の時間", "lateMinutes"],
    ["早退回数", "earlyCount"],
    ["早退の時間", "earlyMinutes"],
    ["欠勤日数", "absentDays"],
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
      const timesheet = monthlyTimesheetOf(dependencies, employee, month);
      const { result, leaves } = timesheet;
      const { totals } = monthlyTardinessOf(
        dependencies,
        employee,
        month,
        timesheet,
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
        ...totals,
      };
    });
}

/**
 * その月の分の、給与向けの集計の確かさ
 * - beforeStart：期間の全部が、このシステムを使い始めた日より前。打刻が無く、集計は0になる。AC-G09
 * - partlyBeforeStart：期間の一部が、使い始めた日より前。その日より前の分は集計に入らない
 * - openEmployeeIds：締めていない人。その人の数は、締めるまでに変わることがある（未確定）。AC-G08
 */
export function payrollMonthStateOf(
  dependencies: Dependencies,
  month: string,
  rows: readonly PayrollRow[],
) {
  const { closingDay, startedOn } = dependencies.repositories.settings.get();
  const period = closingPeriodOf(month, closingDay);
  return {
    period,
    startedOn,
    beforeStart: startedOn !== undefined && period.last < startedOn,
    partlyBeforeStart:
      startedOn !== undefined &&
      period.first < startedOn &&
      startedOn <= period.last,
    openEmployeeIds: rows
      .filter(
        (row) =>
          closeStageOf(dependencies, row.employeeId, month) !==
          CloseStage.closed,
      )
      .map((row) => row.employeeId),
  };
}

/**
 * 給与向けのCSVのファイル名と中身
 * 使い始める前の月は、打刻が無く0になるため出さない。AC-G09
 * 締めていない人がいる月は、未確定であることを利用者が確かめた時（unconfirmedAccepted）だけ出し、ファイル名に「未確定」を付ける。AC-G08
 * 締める前の月も、警告を出したうえで出せるようにする。製品企画の答え（2026-12-14）
 */
export function payrollCsvFileOf(
  dependencies: Dependencies,
  actor: Employee,
  month: string,
  options: Readonly<{ unconfirmedAccepted: boolean }> = {
    unconfirmedAccepted: false,
  },
) {
  const rows = payrollRowsOf(dependencies, actor, month);
  const state = payrollMonthStateOf(dependencies, month, rows);
  if (state.beforeStart) {
    throw new PayrollRuleError(
      `${month}分は、このシステムを使い始めた日（${state.startedOn}）より前の月です。打刻の記録が無いため、給与向けのCSVは出せません。前の仕組みの集計を使ってください。`,
    );
  }
  const isUnconfirmed = state.openEmployeeIds.length > 0;
  if (isUnconfirmed && !options.unconfirmedAccepted) {
    throw new PayrollRuleError(
      `${month}分は、締めていない人が${state.openEmployeeIds.length}人いて、数が未確定です。未確定のまま書き出すことを確かめてから書き出してください。`,
    );
  }
  const unconfirmed = isUnconfirmed ? "-未確定" : "";
  return {
    fileName: `kynt-ai-payroll-${month}${unconfirmed}.csv`,
    content: toPayrollCsv(rows),
  };
}

/** 給与向けのCSV。汎用の形式で出す。給与計算ソフトごとの形式（要件 G-05）は年末の範囲の外 */
export function toPayrollCsv(rows: readonly PayrollRow[]) {
  return toCsv([
    payrollColumns.map(([label]) => label),
    ...rows.map((row) => payrollColumns.map(([, key]) => row[key])),
  ]);
}
