import { approverIdsFor } from "../domain/approval";
import { toBusinessDate } from "../domain/business-date";
import { closingPeriodOf } from "../domain/closing";
import { dayTypeOf, DayType } from "../domain/calendar";
import {
  hasRetiredBy,
  isEmployedDuring,
  isEmployedOn,
  type Employee,
} from "../domain/employee";
import { healthCheckThresholdMinutes } from "../domain/overtime-agreement";
import type { Role } from "../domain/role";
import {
  summarizeStatus,
  type PersonRef,
  type PersonStatus,
  type StatusSummary,
} from "../domain/status-summary";
import {
  todayStateLabels,
  todayStateOf,
  todayStateOrder,
  type TodayState,
} from "../domain/today-status";
import { WorkStyleKind } from "../domain/work-style";
import { effectivePunchesOf } from "./attendance";
import type { Dependencies } from "./dependencies";
import { leaveSummaryOf, takenLeavesOf } from "./leave";
import { closeStageOf } from "./monthly-close";
import { monthlyOvertimeOf, overtimeReportOf } from "./overtime";
import { monthlyTimesheetOf, shiftPatternOn, workStyleOf } from "./timesheet";

/** 全員の状況を見られる権限。要件 M-01 */
const wideRoles: readonly Role[] = ["hr", "executive"];

const approves = (
  user: Employee,
  employee: Employee,
  employees: readonly Employee[],
  today: string,
) => approverIdsFor(employee.id, employees, today).includes(user.id);

/** 状況の一覧を開けるか。人事・労務と経営者、承認する部下がいる人。AC-M02 */
export function canSeeStatusSummary(
  user: Employee,
  employees: readonly Employee[],
  today: string,
) {
  if (wideRoles.some((role) => user.roles.includes(role))) return true;
  return employees.some((e) => approves(user, e, employees, today));
}

/**
 * 状況の一覧に出す人。人事・労務と経営者は全員、ほかは自分が承認する部下だけ。AC-M02
 * その月の締めの期間に1日も在籍していない人は出さない
 */
export function statusTargetsOf(
  dependencies: Dependencies,
  user: Employee,
  month: string,
) {
  const employees = dependencies.repositories.employees.list();
  const today = toBusinessDate(dependencies.now());
  const { closingDay } = dependencies.repositories.settings.get();
  const period = closingPeriodOf(month, closingDay);
  const wide = wideRoles.some((role) => user.roles.includes(role));
  return employees.filter(
    (e) =>
      isEmployedDuring(e, period) &&
      (wide || approves(user, e, employees, today)),
  );
}

/**
 * 1人の状況。承認待ちと年5日は今の状況で、ほかはその月の分
 * 36協定、打刻漏れ、80時間、年5日は、お知らせと同じ判定を使う。AC-C14、AC-E04、AC-F01〜AC-F07、AC-F15
 */
function personStatusOf(
  dependencies: Dependencies,
  employee: Employee,
  month: string,
  today: string,
): PersonStatus {
  const pendingRequests = dependencies.repositories.requests
    .list()
    .filter(
      (r) => r.applicantId === employee.id && r.status === "pending",
    ).length;
  const missingClockOutDays = monthlyTimesheetOf(
    dependencies,
    employee,
    month,
  ).result.days.filter((day) => day.missingClockOut).length;
  const report = overtimeReportOf(dependencies, employee, month, today);
  const alerts = report.status?.alerts ?? [];
  const fiveDaysShort =
    !hasRetiredBy(employee, today) &&
    leaveSummaryOf(dependencies, employee, today).fiveDays.some(
      (s) => s.needsNotice || s.missed,
    );
  const hours = monthlyOvertimeOf(dependencies, employee, month);
  return {
    employeeId: employee.id,
    name: employee.name,
    department: employee.department,
    pendingRequests,
    missingClockOutDays,
    overtimeWarning: alerts.some((a) => a.level === "warning"),
    overtimeExceeded: alerts.some((a) => a.level === "exceeded"),
    fiveDaysShort,
    healthOver80: report.healthExcessMinutes > healthCheckThresholdMinutes,
    closeStage: closeStageOf(dependencies, employee.id, month),
    workingMinutes: hours.workingMinutes,
    legalOvertimeMinutes: hours.legalOvertimeMinutes,
  };
}

/** ログインした人が見られる人の、その月の状況の一覧。要件 M-01 */
export function statusSummaryOf(
  dependencies: Dependencies,
  user: Employee,
  month: string,
): StatusSummary {
  const today = toBusinessDate(dependencies.now());
  return summarizeStatus(
    statusTargetsOf(dependencies, user, month).map((e) =>
      personStatusOf(dependencies, e, month, today),
    ),
  );
}

export type TodayGroup = Readonly<{
  state: TodayState;
  label: string;
  people: readonly PersonRef[];
}>;

/**
 * 今日の出勤の状況。人事・労務と経営者は全員、上長は自分が承認する部下だけ
 * 今日に在籍していない人は出さない。要件 M-02、受け入れ基準 AC-M04、J-02
 */
export function todayStatusOf(
  dependencies: Dependencies,
  user: Employee,
): readonly TodayGroup[] {
  const now = dependencies.now();
  const today = toBusinessDate(now);
  const { calendar } = dependencies.repositories.settings.get();
  const employees = dependencies.repositories.employees.list();
  const wide = wideRoles.some((role) => user.roles.includes(role));
  const people = employees
    .filter(
      (e) =>
        isEmployedOn(e, today) && (wide || approves(user, e, employees, today)),
    )
    .map((employee) => {
      const style = workStyleOf(dependencies, employee, today);
      const isWorkday =
        style.kind === WorkStyleKind.shift
          ? shiftPatternOn(dependencies, employee, style, today) !== undefined
          : dayTypeOf(today, calendar) === DayType.workday;
      const state = todayStateOf({
        punches: effectivePunchesOf(dependencies, employee.id),
        now: now.toISOString(),
        hasLeave: takenLeavesOf(dependencies, employee.id).some(
          (leave) => leave.date === today,
        ),
        isWorkday,
      });
      return { state, employee };
    });
  return todayStateOrder.map((state) => ({
    state,
    label: todayStateLabels[state],
    people: people
      .filter((p) => p.state === state)
      .map(({ employee }) => ({
        employeeId: employee.id,
        name: employee.name,
      })),
  }));
}
