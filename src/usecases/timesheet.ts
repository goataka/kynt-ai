import { absenceOn } from "../domain/absence";
import { toBusinessDate } from "../domain/business-date";
import { pcGapLabel, pcGapOf, pcGapText } from "../domain/pc-log";
import {
  restIntervalOf,
  restShortageLabel,
  restShortagesOf,
} from "../domain/rest-interval";
import {
  flagsOf,
  isUnrecordedWorkday,
  unrecordedLabel,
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
  flexWorkedMinutesOf,
  periodFrameMinutesOf,
  variableCountedMinutesOf,
  type VariablePeriod,
} from "../domain/time-calculation";
import { isMinorOn, minorWorkProblemsOf } from "../domain/minor-worker";
import { variablePeriodMonthsFor } from "../domain/variable-yearly";
import { groupByWorkDate } from "../domain/work-time";
import {
  patternScheduledMinutesOf,
  WorkStyleKind,
  isVariableKind,
  usesPatterns,
  weeklyWorkDaysOf,
  type WorkStyle,
} from "../domain/work-style";
import { calendarFor, DayType, dayTypeOf } from "../domain/calendar";
import { holidaySwapsOf } from "../domain/substitute-holiday";
import { styleWithPattern } from "../domain/shift";
import {
  closingPeriodOf,
  daysOf,
  isWithin,
  type Period,
} from "../domain/closing";
import { effectivePunchesOf, punchHistoryOf } from "./attendance";
import { takenLeavesOf } from "./leave";
import type { Dependencies } from "./dependencies";
import { personalDayTypeFor } from "./substitute-holiday";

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
  const assignment = dependencies.repositories.shiftAssignments
    .listByEmployee(employee.id)
    .find((a) => a.date === date);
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
  const punchesByDate = groupByWorkDate(
    effectivePunchesOf(dependencies, employee.id),
  );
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

/** その月の分の勤務表。締め日の設定で期間を決める。承認された打刻修正を反映して計算する。承認された休暇も返す */
export function monthlyTimesheetOf(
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
  const history = punchHistoryOf(dependencies, employee.id, period);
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
    history,
    flexSettlement: flex,
    flexFrame,
    variablePeriod: variable,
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
  // 会社の週の勤務日（法定休日と所定休日の曜日を除く日数）。人ごとの休日の曜日があれば、その人の曜日で数える（AC-C29）
  const ownCalendar = calendarFor(settings.calendar, employee.holidayWeekdays);
  const companyWeeklyDays =
    7 -
    new Set([
      ownCalendar.legalHolidayWeekday,
      ...ownCalendar.scheduledHolidayWeekdays,
    ]).size;
  const { result, punchesByDate, leaves, requests, styleOn, patternOn } =
    monthlyTimesheetOf(dependencies, employee, month);
  // シフトと1か月単位の変形で割り当ての無い日は休みなので、記録なしにしない。D-025 の水平展開
  // 週の所定労働日数が会社の勤務日より少ない人（週3日のパートなど）は、どの曜日に働くかを持たないので、
  // 打刻の無い平日を欠勤と決められない。記録なしにしない。D-025 の水平展開
  const isAssignedOff = (date: string) => {
    const dayStyle = styleOn(date);
    if (usesPatterns(dayStyle.kind)) return patternOn(date) === undefined;
    return weeklyWorkDaysOf(dayStyle) < companyWeeklyDays;
  };
  const leaveDates = new Set(leaves.map(({ date }) => date));
  // 前の勤務の退勤から、その日の最初の出勤までが会社の休息の時間に足りない日。月をまたいでも測る。AC-C20、L-50
  const restShortages = restShortagesOf(
    punchesByDate,
    restIntervalOf(settings),
  );
  // パソコンの使用時間の記録と打刻の差。読み込んだ日だけを見る。AC-A10、L-32
  const pcLogs = new Map(
    dependencies.repositories.pcLogs
      .listByEmployee(employee.id)
      .map((log) => [log.date, log]),
  );
  const byDate = new Map<string, readonly string[]>();
  for (const day of result.days) {
    const pcLog = pcLogs.get(day.date);
    const pcGap = pcLog && pcGapOf(pcLog, punchesByDate.get(day.date) ?? []);
    const attention = [
      ...(!isAssignedOff(day.date) &&
      isUnrecordedWorkday(day, {
        today,
        hireDate: employee.hireDate,
        retireDate: employee.retireDate,
        startedOn,
        hasPunch: (punchesByDate.get(day.date) ?? []).length > 0,
        // 育児休業や休職などの期間の日は、欠勤ではないので記録なしにしない。AC-E24
        hasLeave:
          leaveDates.has(day.date) ||
          absenceOn(employee.absencePeriods, day.date) !== undefined,
      })
        ? [unrecordedLabel]
        : []),
      ...flagsOf(day, styleOn(day.date), requests, today),
      ...(restShortages.has(day.date) ? [restShortageLabel] : []),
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
