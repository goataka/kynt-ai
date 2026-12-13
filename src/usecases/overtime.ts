import { closingPeriodOf } from "../domain/closing";
import type { Employee } from "../domain/employee";
import {
  addMonthsTo,
  agreementMonthsUntil,
  excessForHealthOf,
  overtimeStatusOf,
  type MonthlyOvertime,
} from "../domain/overtime-agreement";
import { WorkStyleKind } from "../domain/work-style";
import type { Dependencies } from "./dependencies";
import { monthlyTimesheetOf, workStyleOf } from "./timesheet";

/** その月の時間。移行した月の合計があればそれを、無ければ打刻から計算する */
export function monthlyOvertimeOf(
  dependencies: Dependencies,
  employee: Employee,
  month: string,
): MonthlyOvertime {
  const record = dependencies.repositories.monthlyRecords
    .listByEmployee(employee.id)
    .find((r) => r.month === month);
  if (record) {
    return {
      month,
      legalOvertimeMinutes: record.legalOvertimeMinutes,
      legalHolidayMinutes: record.legalHolidayMinutes,
      workingMinutes: record.workingMinutes,
    };
  }
  const { result } = monthlyTimesheetOf(dependencies, employee, month);
  return {
    month,
    legalOvertimeMinutes: result.legalOvertimeMinutes,
    legalHolidayMinutes: result.legalHolidayMinutes,
    workingMinutes: result.workingMinutes,
    actualMinutes: result.actualMinutes,
  };
}

const averageMonths = 6;

/**
 * その月の36協定の状況と、週40時間を超えた時間
 * 管理監督者は36協定の対象外なので status を返さない。AC-F13
 */
export function overtimeReportOf(
  dependencies: Dependencies,
  employee: Employee,
  month: string,
) {
  const { overtimeAgreement } = dependencies.repositories.settings.get();
  const months = [
    ...new Set([
      ...Array.from({ length: averageMonths }, (_, i) =>
        addMonthsTo(month, i - averageMonths + 1),
      ),
      ...agreementMonthsUntil(month, overtimeAgreement.startMonth),
    ]),
  ].sort();
  const history = months.map((m) =>
    monthlyOvertimeOf(dependencies, employee, m),
  );
  const current = history.find((h) => h.month === month)!;
  const { closingDay } = dependencies.repositories.settings.get();
  const isManager =
    workStyleOf(
      dependencies,
      employee,
      closingPeriodOf(month, closingDay).first,
    ).kind === WorkStyleKind.manager;
  return {
    employee,
    month,
    status: isManager
      ? undefined
      : overtimeStatusOf(overtimeAgreement, month, history),
    healthExcessMinutes: excessForHealthOf(current, closingDay),
  };
}
