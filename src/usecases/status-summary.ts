import { approverIdsFor } from "../domain/approval";
import { toBusinessDate } from "../domain/business-date";
import { closingPeriodOf } from "../domain/closing";
import { DayType } from "../domain/calendar";
import {
  hasRetiredBy,
  isEmployedDuring,
  isEmployedOn,
  type Employee,
} from "../domain/employee";
import { CloseStage } from "../domain/monthly-close";
import { PunchKind } from "../domain/punch";
import { healthCheckThresholdMinutes } from "../domain/overtime-agreement";
import type { Role } from "../domain/role";
import {
  StatusItemKind,
  summarizeStatus,
  type PersonRef,
  type PersonStatus,
  type PlaceDays,
  unnamedPlace,
  type StatusSummary,
} from "../domain/status-summary";
import {
  todayStateLabels,
  todayStateOf,
  todayStateOrder,
  type TodayState,
} from "../domain/today-status";
import { absenceOn } from "../domain/absence";
import {
  usesPatterns,
  weeklyWorkDaysOf,
  type WorkStyle,
} from "../domain/work-style";
import { calendarFor } from "../domain/calendar";
import { personalDayTypeFor } from "./substitute-holiday";
import { effectivePunchesOf } from "./attendance";
import type { Dependencies } from "./dependencies";
import { leaveSummaryOf, takenLeavesOf } from "./leave";
import { closeStageOf } from "./monthly-close";
import {
  canSeeHealthExcess,
  monthlyOvertimeOf,
  overtimeReportOf,
} from "./overtime";
import {
  attentionByDateOf,
  monthlyTimesheetOf,
  shiftPatternOn,
  workStyleOf,
} from "./timesheet";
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
 * その月の、勤務先ごとの出勤日数と実労働。勤務先は、その日の出勤の打刻の場所の名前。名前が無い日は「場所の名前なし」
 * 要件 M-03、AC-M06。訪問先は出勤の打刻でないので数えない
 */
function placeDaysOf(
  dependencies: Dependencies,
  employee: Employee,
  month: string,
): PlaceDays[] {
  const { result, punchesByDate } = monthlyTimesheetOf(
    dependencies,
    employee,
    month,
  );
  const totals = new Map<string, { days: number; actualMinutes: number }>();
  result.days
    .filter((day) => day.actualMinutes > 0)
    .forEach((day) => {
      const place =
        (punchesByDate.get(day.date) ?? []).find(
          (p) => p.kind === PunchKind.clockIn,
        )?.place ?? unnamedPlace;
      const before = totals.get(place) ?? { days: 0, actualMinutes: 0 };
      totals.set(place, {
        days: before.days + 1,
        actualMinutes: before.actualMinutes + day.actualMinutes,
      });
    });
  return [...totals].map(([place, total]) => ({ place, ...total }));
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
    places: placeDaysOf(dependencies, employee, month),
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
  /**
   * 今日がその人の出勤日か。シフトは割り当てで、変形労働時間制は割り当てと振替で、ほかは人ごとの休日の曜日と振替で見る
   * 週の所定労働日数が会社の勤務日より少ない人は、どの曜日に働くかを持たないので、出勤日と決めない。勤務表の記録なしと同じ。D-025 の水平展開
   */
  /**
   * 今日がその人の出勤日か。勤務表の記録なし（attentionByDateOf）と同じ見方にする
   * シフトと変形労働時間制は、割り当てのある日だけ。ほかは人ごとの休日の曜日と振替で見る
   * 週の所定労働日数が会社の勤務日より少ない人は、どの曜日に働くかを持たないので、出勤日と決めない。D-025 の水平展開
   */
  const isWorkdayOf = (employee: Employee, style: WorkStyle) => {
    if (usesPatterns(style.kind)) {
      return shiftPatternOn(dependencies, employee, style, today) !== undefined;
    }
    const dayType = personalDayTypeFor(dependencies, employee.id, [], {
      employee,
    })(today);
    if (dayType !== DayType.workday) return false;
    const own = calendarFor(calendar, employee.holidayWeekdays);
    const companyWeeklyDays =
      7 -
      new Set([own.legalHolidayWeekday, ...own.scheduledHolidayWeekdays]).size;
    return weeklyWorkDaysOf(style) >= companyWeeklyDays;
  };
  const people = employees
    .filter(
      (e) =>
        isEmployedOn(e, today) && (wide || approves(user, e, employees, today)),
    )
    .map((employee) => {
      const style = workStyleOf(dependencies, employee, today);
      const isWorkday = isWorkdayOf(employee, style);
      const state = todayStateOf({
        punches: effectivePunchesOf(dependencies, employee.id),
        now: now.toISOString(),
        // 育児休業や休職などの期間も、勤務表の記録なしと同じく休暇に入れる。AC-E24
        hasLeave:
          takenLeavesOf(dependencies, employee.id).some(
            (leave) => leave.date === today,
          ) || absenceOn(employee.absencePeriods, today) !== undefined,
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
