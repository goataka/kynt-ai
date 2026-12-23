import { otherEmployerMinutesIn } from "../domain/other-employer-hours";
import { overlapsDays } from "../domain/date-period";
import { DayType } from "../domain/calendar";
import { closingPeriodOf, daysOf, isWithin } from "../domain/closing";
import type { Employee } from "../domain/employee";
import {
  addMonthsTo,
  agreementMonthsUntil,
  excessForHealthOf,
  forecastAlertOf,
  monthEndForecastOf,
  overtimeStatusOf,
  type MonthlyOvertime,
} from "../domain/overtime-agreement";
import { WorkStyleKind } from "../domain/work-style";
import { agreementForStyle } from "../domain/variable-yearly";
import type { Dependencies } from "./dependencies";
import { monthlyTimesheetOf, workStyleOf } from "./timesheet";

/**
 * 月80時間を超えた時間と、その印を、ほかの人について見られる人。人事・労務だけ。要件 F-06、受け入れ基準 AC-F07、AC-M01
 * 健康に関わる情報なので、知らせを受ける人（本人と人事・労務）にそろえ、上長、経営者、システム管理者には出さない
 * 36協定の画面、状況の一覧のどちらもこれで決める
 */
export const canSeeHealthExcess = (user: Employee) => user.roles.includes("hr");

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
const legalWeeklyMinutes = 40 * 60;

/**
 * 月末の法定外の見込み。今日がその月の期間の中にある時だけ出す。要件 F-07
 * 出勤日は会社のカレンダーの出勤日。シフトの人も会社のカレンダーで数える（見込みは目安で、月の途中では先の割り当てが無いことが多いため）
 * 1か月単位の変形の人は、割り当てで決めた出勤日で数える。割り当ては期間の前に決まっているため（AC-B27）
 */
export function monthEndForecastFor(
  dependencies: Dependencies,
  employee: Employee,
  month: string,
  today: string,
) {
  const { result, period, style } = monthlyTimesheetOf(
    dependencies,
    employee,
    month,
  );
  if (!isWithin(today, period)) return undefined;
  const days = result.days.filter((d) => isWithin(d.date, period));
  const past = days.filter((d) => d.date < today);
  const isWorkday = (d: (typeof days)[number]) => d.dayType === DayType.workday;
  const sum = (pick: (d: (typeof days)[number]) => number) =>
    past.reduce((total, d) => total + pick(d), 0);
  return monthEndForecastOf({
    totalWorkdays: days.filter(isWorkday).length,
    elapsedWorkdays: past.filter(isWorkday).length,
    overtimeMinutes: sum((d) => d.legalOvertimeMinutes),
    flex:
      style.kind === WorkStyleKind.flex
        ? {
            workingMinutes: sum(
              (d) => d.workingMinutes - d.legalHolidayMinutes,
            ),
            frameMinutes: Math.floor((legalWeeklyMinutes * daysOf(period)) / 7),
          }
        : undefined,
  });
}

/**
 * その月の36協定の状況と、週40時間を超えた時間
 * 管理監督者は36協定の対象外なので status を返さない。AC-F13
 * today を渡すと、その月の期間の中なら月末の見込みと、見込みの予告を足す。AC-F15
 */
export function overtimeReportOf(
  dependencies: Dependencies,
  employee: Employee,
  month: string,
  today?: string,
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
  // 副業や兼業の相手の会社の申告を、休日労働を含む上限に足す。AC-C37
  const history = months.map((m) => ({
    ...monthlyOvertimeOf(dependencies, employee, m),
    otherEmployerMinutes: otherEmployerMinutesIn(
      employee.otherEmployerHours,
      m,
    ),
  }));
  const current = history.find((h) => h.month === month)!;
  const { closingDay } = dependencies.repositories.settings.get();
  const style = workStyleOf(
    dependencies,
    employee,
    closingPeriodOf(month, closingDay).first,
  );
  const isManager = style.kind === WorkStyleKind.manager;
  // 対象期間が3か月を超える1年単位の変形の人は、月42時間と年320時間。AC-B36
  const agreement = agreementForStyle(overtimeAgreement, style);
  const status = isManager
    ? undefined
    : overtimeStatusOf(
        agreement,
        month,
        history,
        employee.driver === true,
        (m) =>
          employee.disasterRecoveryPeriods?.some((period) => {
            const { first, last } = closingPeriodOf(m, closingDay);
            return overlapsDays(period, first, last);
          }) ?? false,
      );
  const forecastMinutes =
    status && today !== undefined
      ? monthEndForecastFor(dependencies, employee, month, today)
      : undefined;
  const forecastAlert = status
    ? forecastAlertOf(agreement, month, status.monthlyMinutes, forecastMinutes)
    : undefined;
  return {
    employee,
    month,
    status: status && {
      ...status,
      alerts: forecastAlert ? [...status.alerts, forecastAlert] : status.alerts,
    },
    /** 月末の法定外の見込み。今日がその月の期間の中にある時だけ */
    forecastMinutes,
    healthExcessMinutes: excessForHealthOf(current, closingDay),
  };
}
