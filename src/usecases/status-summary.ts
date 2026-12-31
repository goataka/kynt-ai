import { approverIdsFor } from "../domain/approval";
import { toBusinessDate, toBusinessTime } from "../domain/business-date";
import { closingPeriodOf, monthOfDate } from "../domain/closing";
import {
  employeeOn,
  hasRetiredBy,
  isEmployedDuring,
  isEmployedOn,
  type Employee,
} from "../domain/employee";
import { CloseStage } from "../domain/monthly-close";
import type { LeaveDetail } from "../domain/leave";
import { PunchKind, type Punch } from "../domain/punch";
import { WorkStyleKind, type WorkStyle } from "../domain/work-style";
import { leaveTextOn } from "./leave-text";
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
  TodayState,
} from "../domain/today-status";
import { absenceOn } from "../domain/absence";
import {
  DayNote,
  dayNoteLabels,
  dayNoteOf,
} from "../domain/substitute-holiday";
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
  rememberingTimesheets,
  scheduledWorkdayOf,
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
    // 所属は、選んだ月の分の最後の日の所属。給与向けの集計とそろえる（要件 H-06）
    department: employeeOn(
      employee,
      closingPeriodOf(
        month,
        dependencies.repositories.settings.get().closingDay,
      ).last,
    ).department,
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
  const reading = rememberingTimesheets(dependencies);
  const summary = summarizeStatus(
    statusTargetsOf(dependencies, user, month).map((e) =>
      personStatusOf(reading, e, month, today),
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

export type TodayPerson = PersonRef &
  Readonly<{
    department: string;
    /** 今日の勤務の初めの出勤と、終わりの退勤。0時をまたいで続く勤務は、始まった日の時刻 */
    clockIn: string | undefined;
    clockOut: string | undefined;
    /** 始業の時刻、コアタイム、休暇の単位。休暇の種類は、健康や家族の事情が分かることがあるので出さない */
    plan: string;
    /** 始業を過ぎたのに打刻が無い。時刻を自分で決める人（フレックス、裁量労働、管理監督者）には付けない */
    isLate: boolean;
  }>;

export type TodayGroup = Readonly<{
  state: TodayState;
  label: string;
  people: readonly TodayPerson[];
}>;

/**
 * 今日の出勤の状況。人事・労務と経営者は全員、上長は自分が承認する部下だけ
 * 今日に在籍していない人は出さない。要件 M-02、受け入れ基準 AC-M04、AC-M09、J-02
 */
export function todayStatusOf(
  dependencies: Dependencies,
  user: Employee,
): readonly TodayGroup[] {
  const now = dependencies.now();
  const today = toBusinessDate(now);
  const employees = dependencies.repositories.employees.list();
  const wide = wideRoles.some((role) => user.roles.includes(role));
  const { closingDay } = dependencies.repositories.settings.get();
  const month = monthOfDate(today, closingDay);
  const requests = dependencies.repositories.requests.list();
  const people = employees
    .filter(
      (e) =>
        isEmployedOn(e, today) && (wide || approves(user, e, employees, today)),
    )
    .map((employee) => {
      const timesheet = monthlyTimesheetOf(dependencies, employee, month);
      const punches = effectivePunchesOf(dependencies, employee.id);
      const leave = takenLeavesOf(dependencies, employee.id).find(
        ({ date }) => date === today,
      );
      // 承認された代休の日は、出勤日でも休み。AC-D21
      const isCompensatory =
        dayNoteOf(
          today,
          requests.filter(({ applicantId }) => applicantId === employee.id),
        ) === DayNote.compensatoryLeave;
      const state = todayStateOf({
        punches,
        now: now.toISOString(),
        // 育児休業や休職などの期間も、勤務表の記録なしと同じく休暇に入れる。AC-E24
        hasLeave:
          leave !== undefined ||
          isCompensatory ||
          absenceOn(employee.absencePeriods, today) !== undefined,
        // 今日がその人の出勤日か。勤務表の記録なし、遅刻と欠勤と同じ見方を使う。D-041、RT-10
        isWorkday: scheduledWorkdayOf(dependencies, employee, timesheet)(today),
      });
      const style = timesheet.styleOn(today);
      return {
        employeeId: employee.id,
        name: employee.name,
        department: employeeOn(employee, today).department,
        state,
        ...todayTimesOf(punches, state, now),
        plan: isCompensatory
          ? dayNoteLabels.compensatoryLeave
          : todayPlanOf(dependencies, employee.id, today, state, style, leave),
        isLate:
          state === TodayState.notYet &&
          (startTimeOf(style) ?? "24:00") < toBusinessTime(now.toISOString()),
      };
    })
    .toSorted((a, b) => Number(b.isLate) - Number(a.isLate));
  return todayStateOrder.map((state) => ({
    state,
    label: todayStateLabels[state],
    people: people.filter((p) => p.state === state),
  }));
}

/** 出勤と退勤の時刻。勤務の無い人（未出勤、休暇、休日）は、前の日の打刻を出さないよう空にする */
function todayTimesOf(
  punches: readonly Punch[],
  state: TodayState,
  now: Date,
): Pick<TodayPerson, "clockIn" | "clockOut"> {
  const none = { clockIn: undefined, clockOut: undefined };
  if (
    state !== TodayState.working &&
    state !== TodayState.onBreak &&
    state !== TodayState.left
  )
    return none;
  const sorted = punches
    .filter((p) => Date.parse(p.punchedAt) <= now.getTime())
    .toSorted((a, b) => a.punchedAt.localeCompare(b.punchedAt));
  const last = sorted.findLast((p) => p.kind === PunchKind.clockIn);
  if (!last) return none;
  const day = toBusinessDate(last.punchedAt);
  // 1日に2回出勤した人は、初めの出勤から見せる
  const first = sorted.find(
    (p) => p.kind === PunchKind.clockIn && toBusinessDate(p.punchedAt) === day,
  );
  const end =
    state === TodayState.left
      ? sorted.findLast((p) => p.kind === PunchKind.clockOut)
      : undefined;
  return { clockIn: first?.punchedAt, clockOut: end?.punchedAt };
}

/** 会社が決めた始業の時刻。フレックス、裁量労働、管理監督者は自分で決めるので、計算用の時刻があっても出さない */
const startTimeOf = ({ kind, startTime }: WorkStyle) =>
  kind === WorkStyleKind.flex ||
  kind === WorkStyleKind.discretionary ||
  kind === WorkStyleKind.manager
    ? undefined
    : startTime;

function todayPlanOf(
  dependencies: Dependencies,
  employeeId: string,
  today: string,
  state: TodayState,
  style: WorkStyle,
  leave: LeaveDetail | undefined,
) {
  if (leave) return leaveTextOn(dependencies, employeeId, today, leave);
  if (state === TodayState.dayOff || state === TodayState.onLeave) return "";
  if (style.kind === WorkStyleKind.flex)
    return style.coreStartTime
      ? `コアタイム ${style.coreStartTime}から`
      : "フレックス";
  const start = startTimeOf(style);
  return start ? `${start}から` : "";
}
