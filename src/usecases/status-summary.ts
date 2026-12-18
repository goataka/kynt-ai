import { approverIdsFor } from "../domain/approval";
import { toBusinessDate } from "../domain/business-date";
import { closingPeriodOf } from "../domain/closing";
import {
  hasRetiredBy,
  isEmployedDuring,
  type Employee,
} from "../domain/employee";
import { CloseStage } from "../domain/monthly-close";
import { healthCheckThresholdMinutes } from "../domain/overtime-agreement";
import type { Role } from "../domain/role";
import {
  StatusItemKind,
  summarizeStatus,
  type PersonStatus,
  type StatusSummary,
} from "../domain/status-summary";
import type { Dependencies } from "./dependencies";
import { leaveSummaryOf } from "./leave";
import { closeStageOf } from "./monthly-close";
import {
  canSeeHealthExcess,
  monthlyOvertimeOf,
  overtimeReportOf,
} from "./overtime";
import { attentionByDateOf } from "./timesheet";
import { unrecordedLabel } from "../domain/attendance-flags";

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
 * 1人の状況。承認待ち（申請と月の確定）と年5日は今の状況で、ほかはその月の分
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
  const pendingCloses = dependencies.repositories.monthlyCloses
    .list()
    .filter(
      (c) => c.employeeId === employee.id && c.stage === CloseStage.confirmed,
    ).length;
  // 退勤の打刻漏れだけでなく、出勤日に打刻も休暇も無いまま過ぎた日（記録なし）も数える。D-025
  const attention = [
    ...attentionByDateOf(dependencies, employee, month).values(),
  ];
  const missingClockOutDays = attention.filter((flags) =>
    flags.includes("打刻漏れ"),
  ).length;
  const unrecordedDays = attention.filter((flags) =>
    flags.includes(unrecordedLabel),
  ).length;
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
    pendingCloses,
    missingClockOutDays,
    unrecordedDays,
    overtimeWarning: alerts.some((a) => a.level === "warning"),
    overtimeExceeded: alerts.some((a) => a.level === "exceeded"),
    fiveDaysShort,
    healthOver80: report.healthExcessMinutes > healthCheckThresholdMinutes,
    closeStage: closeStageOf(dependencies, employee.id, month),
    workingMinutes: hours.workingMinutes,
    legalOvertimeMinutes: hours.legalOvertimeMinutes,
  };
}

/**
 * ログインした人が見られる人の、その月の状況の一覧。要件 M-01
 * 月80時間超の項目は、人事・労務にだけ出す。上長と経営者には、件数も当てはまる人も出さない。AC-F07、AC-M01
 */
export function statusSummaryOf(
  dependencies: Dependencies,
  user: Employee,
  month: string,
): StatusSummary {
  const today = toBusinessDate(dependencies.now());
  const summary = summarizeStatus(
    statusTargetsOf(dependencies, user, month).map((e) =>
      personStatusOf(dependencies, e, month, today),
    ),
  );
  if (canSeeHealthExcess(user)) return summary;
  return {
    ...summary,
    items: summary.items.filter(
      (item) => item.kind !== StatusItemKind.healthOver80,
    ),
  };
}
