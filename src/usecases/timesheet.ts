import { absenceOn } from "../domain/absence";
import { workDateGroupsOf } from "./work-dates";
import { toBusinessDate } from "../domain/business-date";
import { pcGapLabel, pcGapOf, pcGapText } from "../domain/pc-log";
import {
  restIntervalOf,
  restShortageLabel,
  restShortagesOf,
} from "../domain/rest-interval";
import { driverDayProblemsOf, isTruckDriver } from "../domain/driver-hours";
import {
  flagsOf,
  isUnrecordedWorkday,
  unrecordedLabel,
  workedRestLabel,
} from "../domain/attendance-flags";
import {
  SecondJobOrder,
  secondJobIn,
  workStyleIdOn,
  type Employee,
} from "../domain/employee";
import {
  flexSettlementMonthsFor,
  flexSettlementMonthsOf,
  type FlexSettlement,
  flexFrameOf,
} from "../domain/flex-settlement";
import {
  calculateMonth,
  calendarDayOf,
  flexWorkedMinutesOf,
  periodFrameMinutesOf,
  variableCountedMinutesOf,
  type VariablePeriod,
} from "../domain/time-calculation";
import { isMinorOn, minorWorkProblemsOf } from "../domain/minor-worker";
import {
  assignmentDeadlineOf,
  variablePeriodMonthsFor,
} from "../domain/variable-yearly";
import {
  patternScheduledMinutesOf,
  WorkStyleKind,
  endsAfterMidnight,
  isVariableKind,
  usesPatterns,
  weeklyWorkDaysOf,
  type WorkStyle,
} from "../domain/work-style";
import { addDays, calendarFor, DayType, dayTypeOf } from "../domain/calendar";
import { intersect, minutesOf, splitIntervals } from "../domain/work-intervals";
import { LeaveUnit } from "../domain/leave";
import {
  isWholeDayRest,
  workedThroughRest,
  type RestUnit,
} from "../domain/partial-rest";
import {
  RequestKind,
  RequestStatus,
  type AttendanceRequest,
} from "../domain/request";
import {
  DayNote,
  dayNoteOf,
  holidaySwapsOf,
  isCompensatoryLeaveOn,
} from "../domain/substitute-holiday";
import { styleWithPattern } from "../domain/shift";
import {
  closingPeriodOf,
  daysOf,
  isWithin,
  monthOfDate,
  type Period,
} from "../domain/closing";
import { effectivePunchesOf, punchHistoryOf } from "./attendance";
import { takenLeavesOf } from "./leave";
import { usableAssignmentsOf } from "./shift-assignments";
import type { Dependencies } from "./dependencies";
import { isWorkdayRest, personalDayTypeFor } from "./substitute-holiday";

/** 勤務形態が見つからない時（読み込んだデータの欠けなど）は、9時から18時の固定時間として計算する */
export const fallbackWorkStyle: WorkStyle = {
  id: "fallback",
  name: "固定時間（既定）",
  kind: WorkStyleKind.fixed,
  scheduledMinutes: 8 * 60,
  deemedMinutes: 0,
};

/** その日に使う勤務形態。要件 B-09 */
export function workStyleOf(
  dependencies: Dependencies,
  employee: Employee,
  date: string,
) {
  const id = workStyleIdOn(employee, date);
  return (
    dependencies.repositories.workStyles
      .list()
      .find((style) => style.id === id) ?? fallbackWorkStyle
  );
}

/** シフトと1か月単位の変形の人の、その日に割り当てた勤務パターン。要件 B-02、B-07 */
export function shiftPatternOn(
  dependencies: Dependencies,
  employee: Employee,
  style: WorkStyle,
  date: string,
) {
  if (!usesPatterns(style.kind)) return undefined;
  const assignment = usableAssignmentsOf(dependencies, employee).find(
    (a) => a.date === date,
  );
  return style.patterns?.find(({ id }) => id === assignment?.patternId);
}

/** 1か月単位の変形の、勤務パターンを割り当てていない日の勤務形態。所定は0 */
const unassignedVariableStyle = (style: WorkStyle): WorkStyle => ({
  ...style,
  scheduledMinutes: 0,
  startTime: undefined,
  endTime: undefined,
  breakMinutes: undefined,
});

/** その人の打刻を勤務の日ごとに分けた物。どの月の計算でも同じなので、続けて読む間は1回だけ分ける */
function punchesByDateOf(dependencies: Dependencies, employee: Employee) {
  return rememberedIn(dependencies, employee, "punchesByDate", () =>
    workDateGroupsOf(
      dependencies,
      employee.id,
      effectivePunchesOf(dependencies, employee.id),
    ),
  );
}

/**
 * その月の時間を計算する。清算期間が1か月を超えるフレックスは flexSettlement で、
 * 1年単位の変形は variablePeriod で、前の月までの実績を渡す
 */
function calculateTimesheet(
  dependencies: Dependencies,
  employee: Employee,
  month: string,
  flexSettlement: FlexSettlement | undefined,
  variablePeriod?: VariablePeriod,
) {
  const { closingDay } = dependencies.repositories.settings.get();
  const period = closingPeriodOf(month, closingDay);
  // 勤務形態の変更は締めの期間の初日からなので、期間の初日の勤務形態で計算する
  const style = workStyleOf(dependencies, employee, period.first);
  const patternOn = (date: string) =>
    shiftPatternOn(dependencies, employee, style, date);
  const isVariable = isVariableKind(style.kind);
  // 1か月単位の変形で振替で休みにした日は、割り当てがあっても休日として計算する。所定は0。要件 B-07、D-09、AC-B26
  const swappedHolidays = new Set(
    holidaySwapsOf(
      dependencies.repositories.requests
        .list()
        .filter((r) => r.applicantId === employee.id),
    ).map(({ workday }) => workday),
  );
  const workingPatternOn = (date: string) =>
    isVariable && swappedHolidays.has(date) ? undefined : patternOn(date);
  const styleOn = (date: string) => {
    const pattern = workingPatternOn(date);
    // 変形労働時間制は、割り当ての無い日の所定を0にする。要件 B-07、B-08
    if (!pattern && isVariable) {
      return unassignedVariableStyle(style);
    }
    return styleWithPattern(style, pattern);
  };
  // 会社の暦に、1か月単位の変形の人は割り当てを、振替のある人は承認された振替を重ねる。振替の判定と同じ区分。要件 B-07、D-09、AC-B27
  const personalDayTypeOf = personalDayTypeFor(dependencies, employee.id, [], {
    employee,
  });
  const calendar = calendarFor(
    dependencies.repositories.settings.get().calendar,
    employee.holidayWeekdays,
  );
  /**
   * 1か月単位の変形の週の基準に使う、期間の前に特定した所定。振替で区分が変わっても変えない
   * 会社の暦の法定休日に割り当てた所定は入れない（AC-B24）。昭63.3.14 基発150号、AC-B26
   */
  const specifiedMinutesOf = (date: string) => {
    const pattern = patternOn(date);
    return pattern === undefined ||
      dayTypeOf(date, calendar) === DayType.legalHoliday
      ? 0
      : patternScheduledMinutesOf(pattern);
  };
  const punchesByDate = punchesByDateOf(dependencies, employee);
  const result = calculateMonth({
    month,
    period,
    style,
    styleOn,
    flexSettlement,
    variablePeriod,
    dayTypeOf: personalDayTypeOf,
    specifiedMinutesOf: isVariable ? specifiedMinutesOf : undefined,
    punchesOf: (date) => punchesByDate.get(date) ?? [],
    now: dependencies.now().toISOString(),
    // 副業の管理モデルで、自社が後から契約した人は、労働時間をすべて法定外にする。AC-C28
    laterContract:
      secondJobIn(employee, period)?.order === SecondJobOrder.later,
  });
  return { style, styleOn, patternOn, period, result, punchesByDate };
}

/** 在籍した日だけに切った期間。在籍した日が無ければ undefined */
function employedPartOf(period: Period, employee: Employee) {
  const first =
    employee.hireDate > period.first ? employee.hireDate : period.first;
  const retire = employee.retireDate;
  const last =
    retire !== undefined && retire < period.last ? retire : period.last;
  return first <= last ? { first, last } : undefined;
}

/**
 * 清算期間が1か月を超えるフレックスの、この月の位置と前の月までの実績。1か月の人は undefined
 * 途中で入社や退職をした人は、在籍した期間で清算し、退職した月を最後の月とする（第32条の3の2）。要件 B-08、AC-B30
 */
function flexSettlementFor(
  dependencies: Dependencies,
  employee: Employee,
  style: WorkStyle,
  month: string,
) {
  if (flexSettlementMonthsOf(style) <= 1) return undefined;
  const { closingDay } = dependencies.repositories.settings.get();
  const months = flexSettlementMonthsFor(style, month);
  const periods = months.map((m) => closingPeriodOf(m, closingDay));
  const index = months.indexOf(month);
  const whole = {
    first: periods[0]?.first ?? "",
    last: periods.at(-1)?.last ?? "",
  };
  const employed = employedPartOf(whole, employee);
  const retireDate = employee.retireDate;
  const current = periods[index];
  const retiresThisMonth =
    retireDate !== undefined &&
    current !== undefined &&
    isWithin(retireDate, current);
  const priors = months.slice(0, index).map(
    (prior) =>
      calculateTimesheet(dependencies, employee, prior, {
        isLast: false,
        periodDays: 0,
        priorWorkedMinutes: 0,
        priorExcessMinutes: 0,
      }).result,
  );
  const settlement: FlexSettlement = {
    isLast: index === months.length - 1 || retiresThisMonth,
    periodDays: employed ? daysOf(employed) : 0,
    priorWorkedMinutes: priors.reduce(
      (total, r) => total + flexWorkedMinutesOf(r.days),
      0,
    ),
    priorExcessMinutes: priors.reduce(
      (total, r) => total + r.legalOvertimeMinutes,
      0,
    ),
  };
  return { months, index, settlement };
}

/**
 * 1年単位の変形の、この月の対象期間と前の月までの実績。1年単位の変形でなければ undefined
 * 途中で入社や退職をした人は、在籍した期間を対象期間とし、退職した月を最後の月とする（第32条の4の2）。要件 B-08、AC-B35
 */
function variablePeriodFor(
  dependencies: Dependencies,
  employee: Employee,
  style: WorkStyle,
  month: string,
) {
  if (style.kind !== WorkStyleKind.variableYearly) return undefined;
  const { closingDay } = dependencies.repositories.settings.get();
  const months = variablePeriodMonthsFor(style, month);
  if (months.length <= 1) return undefined;
  const periods = months.map((m) => closingPeriodOf(m, closingDay));
  const index = months.indexOf(month);
  const whole = {
    first: periods[0]?.first ?? "",
    last: periods.at(-1)?.last ?? "",
  };
  const employed = employedPartOf(whole, employee) ?? whole;
  const retireDate = employee.retireDate;
  const current = periods[index];
  const retiresThisMonth =
    retireDate !== undefined &&
    current !== undefined &&
    isWithin(retireDate, current);
  const prior: VariablePeriod = {
    ...employed,
    isLast: false,
    priorCountedMinutes: 0,
  };
  const priorCountedMinutes = months
    .slice(0, index)
    .reduce(
      (total, priorMonth) =>
        total +
        variableCountedMinutesOf(
          calculateTimesheet(
            dependencies,
            employee,
            priorMonth,
            undefined,
            prior,
          ).result.days,
        ),
      0,
    );
  const variablePeriod: VariablePeriod = {
    ...employed,
    isLast: index === months.length - 1 || retiresThisMonth,
    priorCountedMinutes,
  };
  return { months, index, whole, variablePeriod };
}

/**
 * 全員の知らせのように、書き込まずに同じ人の同じ月を何度も読む間だけ、勤務表の計算を1回にする
 * 36協定は1人について直近の半年と対象期間の月を、前の月と今の月の2回読むので、覚えないと同じ計算を3倍ほどする
 */
export const rememberingTimesheets = (
  dependencies: Dependencies,
): Dependencies => ({ ...dependencies, remembered: new WeakMap() });

/** 覚える所がある時は、その人の同じ計算を1回だけする */
function rememberedIn<T>(
  { remembered }: Dependencies,
  employee: Employee,
  key: string,
  calculate: () => T,
): T {
  if (remembered === undefined) return calculate();
  const known = remembered.get(employee) ?? new Map<string, unknown>();
  remembered.set(employee, known);
  if (!known.has(key)) known.set(key, calculate());
  return known.get(key) as T;
}

/** その月の分の勤務表。締め日の設定で期間を決める。承認された打刻修正を反映して計算する。承認された休暇も返す */
export function monthlyTimesheetOf(
  dependencies: Dependencies,
  employee: Employee,
  month: string,
) {
  return rememberedIn(dependencies, employee, `timesheet:${month}`, () =>
    calculateMonthlyTimesheet(dependencies, employee, month),
  );
}

function calculateMonthlyTimesheet(
  dependencies: Dependencies,
  employee: Employee,
  month: string,
) {
  const { closingDay } = dependencies.repositories.settings.get();
  const first = closingPeriodOf(month, closingDay).first;
  const flex = flexSettlementFor(
    dependencies,
    employee,
    workStyleOf(dependencies, employee, first),
    month,
  );
  const variable = variablePeriodFor(
    dependencies,
    employee,
    workStyleOf(dependencies, employee, first),
    month,
  );
  const { style, styleOn, patternOn, period, result, punchesByDate } =
    calculateTimesheet(
      dependencies,
      employee,
      month,
      flex?.settlement,
      variable?.variablePeriod,
    );
  const leaves = takenLeavesOf(dependencies, employee.id).filter((leave) =>
    isWithin(leave.date, period),
  );
  const requests = dependencies.repositories.requests
    .list()
    .filter(
      (r) => r.applicantId === employee.id && isWithin(r.targetDate, period),
    );
  // フレックスの人の、清算期間の総枠までの残り。前の月の総労働も足す。要件 C-08、AC-C38
  const flexFrame =
    style.kind === WorkStyleKind.flex
      ? flexFrameOf(
          flex?.settlement.periodDays ?? daysOf(period),
          (flex?.settlement.priorWorkedMinutes ?? 0) +
            flexWorkedMinutesOf(result.days),
          periodFrameMinutesOf,
        )
      : undefined;
  return {
    style,
    styleOn,
    patternOn,
    period,
    result,
    punchesByDate,
    leaves,
    requests,
    /** 打刻と打刻修正の履歴。勤務表の画面と印刷だけが読むので、読む時に計算する */
    get history() {
      return punchHistoryOf(dependencies, employee.id, period);
    },
    flexSettlement: flex,
    flexFrame,
    variablePeriod: variable,
  };
}

/**
 * その人のその日が、休んでよいと決まっている日か。承認された休暇（半休と時間単位も）、承認された代休、育児休業や休職などの期間
 * 打刻が無くても、記録なし、欠勤、未出勤にしない（AC-A03、AC-D21、AC-E24）
 * 別々に書いて、代休が抜けていた（不具合 D-104）ので、休みの種類を足す時は、ここだけに足す
 */
export function isExcusedOn(
  employee: Employee,
  {
    leaves,
    requests,
  }: Pick<ReturnType<typeof monthlyTimesheetOf>, "leaves" | "requests">,
): (date: string) => boolean {
  const leaveDates = new Set(leaves.map(({ date }) => date));
  return (date) =>
    leaveDates.has(date) ||
    isCompensatoryLeaveOn(date, requests) ||
    absenceOn(employee.absencePeriods, date) !== undefined;
}

/**
 * その人のその日が、出勤するはずの日か（出勤日）。打刻が無い時に、記録なし、欠勤、未出勤にしてよいかを決める
 * 勤務表の記録なし、遅刻と欠勤、今日の出勤の状況で、同じ見方を使う。別々に書いて食い違ったため（不具合 D-041、RT-10）
 * 日は、その月の締めの期間の中の日
 */
export function scheduledWorkdayOf(
  dependencies: Dependencies,
  employee: Employee,
  timesheet: Pick<
    ReturnType<typeof monthlyTimesheetOf>,
    "result" | "styleOn" | "patternOn" | "requests"
  >,
): (date: string) => boolean {
  const settings = dependencies.repositories.settings.get();
  // 会社の週の勤務日（法定休日と所定休日の曜日を除く日数）。人ごとの休日の曜日があれば、その人の曜日で数える（AC-C29）
  const ownCalendar = calendarFor(settings.calendar, employee.holidayWeekdays);
  const companyWeeklyDays =
    7 -
    new Set([
      ownCalendar.legalHolidayWeekday,
      ...ownCalendar.scheduledHolidayWeekdays,
    ]).size;
  const dayTypes = new Map(
    timesheet.result.days.map((day) => [day.date, day.dayType]),
  );
  return (date) => {
    // 振替は、割り当てより先に見る。シフトと変形の人は、出勤日にした日に割り当てが無く、休みにした日に割り当てが残るため（不具合 D-108）
    const note = dayNoteOf(date, timesheet.requests);
    if (note === DayNote.swappedWorkday) return true;
    if (note === DayNote.swappedHoliday) return false;
    const dayStyle = timesheet.styleOn(date);
    // シフトは、割り当てのある日が出勤日。会社の休日でも割り当てがあれば出勤日
    if (dayStyle.kind === WorkStyleKind.shift) {
      return timesheet.patternOn(date) !== undefined;
    }
    const isWorkday = dayTypes.get(date) === DayType.workday;
    // 変形労働時間制は、割り当てのある日
    if (usesPatterns(dayStyle.kind)) {
      return isWorkday && timesheet.patternOn(date) !== undefined;
    }
    // 週の所定労働日数が会社の勤務日より少ない人は、どの曜日に働くかを持たないので、出勤日と決めない
    return isWorkday && weeklyWorkDaysOf(dayStyle) >= companyWeeklyDays;
  };
}

/**
 * その月の日ごとの、手を打つ要る印（記録なし、打刻漏れ、休憩不足、休息不足、長時間、申請との違い、パソコンとの差）。印の無い日は入れない
 * 勤務表の「要確認」、状況の一覧の打刻漏れ、本人の確定の前の確かめで、同じ数え方を使う。AC-K57、AC-M01、不具合 D-025
 */
export function attentionByDateOf(
  dependencies: Dependencies,
  employee: Employee,
  month: string,
): ReadonlyMap<string, readonly string[]> {
  const today = toBusinessDate(dependencies.now());
  const settings = dependencies.repositories.settings.get();
  const { startedOn } = settings;
  const timesheet = monthlyTimesheetOf(dependencies, employee, month);
  const { result, punchesByDate, requests, styleOn } = timesheet;
  // シフトと変形で割り当ての無い日、週の所定労働日数の少ない人の平日は、記録なしにしない。D-025 の水平展開
  // 遅刻と欠勤、今日の出勤の状況と同じ見方を使う。D-041
  const isScheduledWorkday = scheduledWorkdayOf(
    dependencies,
    employee,
    timesheet,
  );
  const isExcused = isExcusedOn(employee, timesheet);
  // 変形の人が振替で出勤する日には割り当てが無く、所定が0になる。働いた分が全部残業に見えないよう、代わりに休みにした日の所定と比べる（D-103、AC-C44）
  const swaps = isVariableKind(timesheet.style.kind)
    ? holidaySwapsOf(requests)
    : [];
  const comparedStyleOn = (date: string) => {
    const swap = swaps.find(({ holiday }) => holiday === date);
    const pattern = swap && timesheet.patternOn(swap.workday);
    return pattern ? styleWithPattern(timesheet.style, pattern) : styleOn(date);
  };
  // 前の勤務の退勤から、その日の最初の出勤までが会社の休息の時間に足りない日。月をまたいでも測る。AC-C20、L-50
  const restShortages = restShortagesOf(
    punchesByDate,
    restIntervalOf(settings),
  );
  // トラックの運転者の、拘束時間が15時間を超えた日と、休息期間が9時間に足りない日。改善基準告示、AC-F39、L-52
  const driverProblems = isTruckDriver(employee)
    ? driverDayProblemsOf(punchesByDate)
    : new Map<string, string[]>();
  // パソコンの使用時間の記録と打刻の差。読み込んだ日だけを見る。AC-A10、L-32
  const pcLogs = new Map(
    dependencies.repositories.pcLogs
      .listByEmployee(employee.id)
      .map((log) => [log.date, log]),
  );
  // 欠勤と決めた日は、本人か上長が確かめた日なので、記録なしの要確認にしない。新-77、AC-A17
  const decidedAbsences = new Set(
    dependencies.repositories.absenceDecisions
      .listByEmployee(employee.id)
      .map(({ date }) => date),
  );
  const byDate = new Map<string, readonly string[]>();
  for (const day of result.days) {
    const pcLog = pcLogs.get(day.date);
    const pcGap = pcLog && pcGapOf(pcLog, punchesByDate.get(day.date) ?? []);
    const attention = [
      ...(!decidedAbsences.has(day.date) &&
      isScheduledWorkday(day.date) &&
      isUnrecordedWorkday(day, {
        today,
        hireDate: employee.hireDate,
        retireDate: employee.retireDate,
        startedOn,
        hasPunch: (punchesByDate.get(day.date) ?? []).length > 0,
        hasLeave: isExcused(day.date),
      })
        ? [unrecordedLabel]
        : []),
      ...(requests.some(
        (r) =>
          r.targetDate === day.date &&
          r.status === RequestStatus.approved &&
          isWorkdayRest(r),
      ) &&
      workOnRestOf(dependencies, employee, timesheet, day.date) !== undefined
        ? [workedRestLabel]
        : []),
      ...flagsOf(day, comparedStyleOn(day.date), requests, today),
      ...(restShortages.has(day.date) ? [restShortageLabel] : []),
      ...(driverProblems.get(day.date) ?? []),
      // 何分ずれたかを添え、パソコンの記録を別に見なくても確かめられるようにする
      ...(pcGap ? [`${pcGapLabel}（${pcGapText(pcGap)}）`] : []),
      // 18歳未満の人の時間外、休日労働、深夜は、法令でさせられないため要確認にする（AC-F25、AC-F26）
      ...(isMinorOn(employee, day.date)
        ? minorWorkProblemsOf(day).map((problem) => `18歳未満の${problem}`)
        : []),
    ];
    if (attention.length > 0) byDate.set(day.date, attention);
  }
  return byDate;
}

/** その日の休みの単位。会社が決めた休暇（慶弔など）も入れる。代休と、単位の無い古い休暇は全日 */
const restUnitsOn = (
  requests: readonly AttendanceRequest[],
  date: string,
): RestUnit[] =>
  requests
    .filter(
      ({ kind, status, targetDate }) =>
        targetDate === date &&
        status === RequestStatus.approved &&
        (kind === RequestKind.leave || kind === RequestKind.compensatoryLeave),
    )
    .map(({ leave }) => leave ?? { unit: LeaveUnit.full });

/**
 * 休みの日に働いたか。その日の休みを合わせて見る。不具合 D-111、D-112、AC-E51、AC-E52
 * - 1日の休み（全日、午前と午後の半休など）：その日に働いた（worked）か、前の日の勤務が0時を過ぎて続いた（overnight）か
 * - 1日に満たない休み：休むはずの時間の半分より多く働いた（partly）か。見方は workedThroughRest
 * 年次有給休暇の1日は、原則として暦日の0時から24時（昭26.9.26 基収3964号、昭63.3.14 基発150号）。前の日の残業が0時を過ぎると、1日の休みにならない
 * もともと0時をまたぐ勤務は、その勤務を含む続く24時間を1日とするので見ない。前の日と、休む日のどちらの勤務パターンでも同じ
 * 退勤の打刻が無い勤務は、打刻漏れの印が出るので見ない
 */
export function workOnRestOf(
  dependencies: Dependencies,
  employee: Employee,
  timesheet: Pick<
    ReturnType<typeof monthlyTimesheetOf>,
    "result" | "punchesByDate" | "requests" | "style" | "styleOn" | "patternOn"
  >,
  date: string,
): "worked" | "overnight" | "partly" | undefined {
  const { result, punchesByDate, requests, styleOn, patternOn } = timesheet;
  // シフトと変形の人が振替で出勤する日には割り当てが無いので、代わりに休みにした日の割り当てで見る
  const swap = holidaySwapsOf(requests).find(({ holiday }) => holiday === date);
  const swapped = swap && patternOn(swap.workday);
  const ownStyle = swapped
    ? styleWithPattern(timesheet.style, swapped)
    : styleOn(date);
  const units = restUnitsOn(requests, date);
  // 夜勤の人が0時の後に出勤した勤務は、次の日の勤務になるので、前と後の日の打刻も渡す
  const workedThrough = () =>
    workedThroughRest({
      date,
      punches: [-1, 0, 1].map((n) => punchesByDate.get(addDays(date, n)) ?? []),
      style: ownStyle,
      units,
    });
  if (!isWholeDayRest(units, ownStyle.scheduledMinutes)) {
    return workedThrough() ? "partly" : undefined;
  }
  if (result.days.some((d) => d.date === date && d.actualMinutes > 0)) {
    return "worked";
  }
  const before = addDays(date, -1);
  const { work } = splitIntervals(punchesByDate.get(before) ?? []);
  // 1分に満たない打刻のずれは数えない（労働時間は1分単位で数える）
  const reaches = minutesOf(intersect(work, [calendarDayOf(date)])) >= 1;
  const { closingDay } = dependencies.repositories.settings.get();
  // 前の日は前の月のことがあるので、日ごとに、その月の勤務形態と割り当てを引く
  const isOvernight = (day: string) => {
    const style = workStyleOf(
      dependencies,
      employee,
      closingPeriodOf(monthOfDate(day, closingDay), closingDay).first,
    );
    const hours = usesPatterns(style.kind)
      ? shiftPatternOn(dependencies, employee, style, day)
      : style;
    return hours !== undefined && endsAfterMidnight(hours);
  };
  if (reaches && !isOvernight(before) && !isOvernight(date)) return "overnight";
  // 夜勤の前か後の日に数える勤務でも、休む日の所定の時間帯の半分より多く働けば、休んだことにならない
  return workedThrough() ? "worked" : undefined;
}

/**
 * 年次有給休暇を取らせてよい日か。年休は労働の義務のある日に取るもの
 * シフトと変形労働時間制の人は、割り当てのある出勤日（scheduledWorkdayOf と同じ見方）。会社の休日でも割り当てがあれば取らせてよい
 * ほかの人は、その人の暦の勤務日。週の所定労働日数が会社より少ない人は、どの曜日に働くかを持たないので、勤務日なら取らせてよいとする
 * 計画的付与（E-15）と時季指定（E-12）で同じ見方を使う。不具合 D-044
 */
export function leaveWorkdayOf(
  dependencies: Dependencies,
  employee: Employee,
  date: string,
): boolean {
  const { closingDay } = dependencies.repositories.settings.get();
  const timesheet = monthlyTimesheetOf(
    dependencies,
    employee,
    monthOfDate(date, closingDay),
  );
  const kind = timesheet.styleOn(date).kind;
  if (kind === WorkStyleKind.shift || usesPatterns(kind)) {
    return scheduledWorkdayOf(dependencies, employee, timesheet)(date);
  }
  return (
    personalDayTypeFor(dependencies, employee.id)(date) === DayType.workday
  );
}

/**
 * 本人が休暇を申請できない休日か。働く日と決まっていない日は、休日と決めつけない
 * シフトと変形労働時間制の人は、その月の割り当てがまだ1日も無ければ、先に休みの希望を出せるように申請できる
 * 変形の人は、次の2つは割り当てが無くても決まっている（不具合 D-110）
 * - 法定休日：割り当てがあっても法定休日のまま（AC-B25）
 * - 割り当てを変えられる期限を過ぎた月：もう割り当てられず、全部の日が所定休日になる
 */
export function isDecidedHoliday(
  dependencies: Dependencies,
  employee: Employee,
  date: string,
): boolean {
  if (leaveWorkdayOf(dependencies, employee, date)) return false;
  const { closingDay } = dependencies.repositories.settings.get();
  const timesheet = monthlyTimesheetOf(
    dependencies,
    employee,
    monthOfDate(date, closingDay),
  );
  const { kind } = timesheet.styleOn(date);
  if (kind !== WorkStyleKind.shift && !usesPatterns(kind)) return true;
  if (
    personalDayTypeFor(dependencies, employee.id)(date) ===
      DayType.legalHoliday &&
    isVariableKind(kind)
  ) {
    return true;
  }
  const deadline = assignmentDeadlineOf(
    timesheet.style,
    monthOfDate(date, closingDay),
    timesheet.period.first,
  );
  if (deadline !== undefined && toBusinessDate(dependencies.now()) > deadline) {
    return true;
  }
  return timesheet.result.days.some(
    (day) => timesheet.patternOn(day.date) !== undefined,
  );
}

/**
 * その月の要確認の要約。要確認のある日の数と、印ごとの日の数（多い順）
 * 上長が月の確定を承認する前に、勤務表へ行かずに中身の当たりを付けられるようにする（PURE の P-8、AC-G21）
 * 印の後ろの括弧の中（ずれた分など）は、同じ印にまとめるために外す
 */
export function attentionSummaryOf(
  dependencies: Dependencies,
  employee: Employee,
  month: string,
) {
  const byDate = attentionByDateOf(dependencies, employee, month);
  const counts = new Map<string, number>();
  for (const labels of byDate.values()) {
    for (const label of new Set(labels.map((l) => l.replace(/（.*$/, "")))) {
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
  }
  return {
    days: byDate.size,
    labels: [...counts.entries()].toSorted((a, b) => b[1] - a[1]),
  };
}

/**
 * 月の確定を承認する前に見る、その月の時間の合計。勤務表の合計と同じ値
 * 実労働と法定外はいつも出し、深夜と休日は、時間のある時だけ出す（勤務表の列と同じ考え方、AC-K77）。機能候補 新-79、AC-G25
 */
export function closeTotalsOf(
  dependencies: Dependencies,
  employee: Employee,
  month: string,
): readonly (readonly [label: string, minutes: number])[] {
  const { result } = monthlyTimesheetOf(dependencies, employee, month);
  return [
    ["実労働", result.actualMinutes],
    ["法定外", result.legalOvertimeMinutes],
    ...(
      [
        ["深夜", result.nightMinutes],
        ["法定休日", result.legalHolidayMinutes],
        ["所定休日", result.scheduledHolidayMinutes],
      ] as const
    ).filter(([, minutes]) => minutes > 0),
  ];
}
