import { closingPeriodOf, daysOf, type Period } from "./closing";
import { DayType, weekStartOf, addDays } from "./calendar";
import { flexMonthExcessOf, type FlexSettlement } from "./flex-settlement";
import { isNightWorkDay, nightWindowsAround } from "./night";
import { PunchKind, type Punch } from "./punch";
import { visitSummaryOf } from "./visit";
import { WorkStyleKind, isVariableKind, type WorkStyle } from "./work-style";
import {
  intersect,
  minutesOf,
  splitIntervals,
  type Interval,
} from "./work-intervals";

/*
 * 法令の根拠。2026-12-13 に厚生労働省の法令等データベースの労働基準法で確かめた
 * https://www.mhlw.go.jp/web/t_doc?dataId=73022000
 * - 1日8時間、1週40時間：第32条
 * - 休憩：第34条第1項
 * - 法定休日：第35条。どの曜日にするかは会社の暦で決める
 * - 時間外、休日、月60時間超、深夜（22時から5時）の割増：第37条第1項、第4項
 * - 管理監督者は労働時間と休憩と休日の規定から外れるが、深夜は外れない：第41条第2号
 *   深夜は厚生労働省の資料による https://www.mhlw.go.jp/bunya/roudoukijun/dl/kanri.pdf
 * - フレックスの総枠は、清算期間を平均して週40時間：第32条の3
 * - 1か月単位の変形の法定外は、日、週、期間の3段で数える：第32条の2、昭63.1.1 基発1号
 * - 週は、就業規則に定めが無ければ日曜から土曜：昭63.1.1 基発1号
 * - 日をまたぐ勤務は、始業した日の1日の労働とする：昭63.1.1 基発1号
 *   通達は大阪府の労働相談の資料で確かめた https://www.pref.osaka.lg.jp/documents/6136/028.pdf
 */
const legalDailyMinutes = 8 * 60;
const legalWeeklyMinutes = 40 * 60;
const monthlyPremiumThresholdMinutes = 60 * 60;
const daysPerWeek = 7;

/** 労働時間が6時間を超えると45分、8時間を超えると60分の休憩が要る。第34条第1項 */
const breakRules = [
  { overMinutes: 8 * 60, requiredMinutes: 60 },
  { overMinutes: 6 * 60, requiredMinutes: 45 },
] as const;

export type DayInput = Readonly<{
  /** 勤務の日。出勤した日 */
  date: string;
  /** 暦日の区分。日をまたぐ勤務は、翌日の区分も使う */
  dayTypeOf: (date: string) => DayType;
  style: WorkStyle;
  /** その勤務の日の打刻。時刻の順 */
  punches: readonly Punch[];
  /** 今の時刻。ISO 8601。打刻漏れの印に使う */
  now: string;
}>;

export type VariablePeriod = Readonly<{
  first: string;
  last: string;
  isLast: boolean;
  priorCountedMinutes: number;
}>;

export type DailyResult = Readonly<{
  date: string;
  dayType: DayType;
  /** 実際に働いた時間 */
  actualMinutes: number;
  /** 労働時間として数える時間。裁量労働の出勤日はみなし時間 */
  workingMinutes: number;
  breakMinutes: number;
  /** 所定を超え、法定の8時間までの時間。週40時間を超えて法定外にした分は入れない（AC-C25） */
  scheduledExcessMinutes: number;
  /** 1日8時間と週40時間を超えた時間 */
  legalOvertimeMinutes: number;
  nightMinutes: number;
  legalHolidayMinutes: number;
  scheduledHolidayMinutes: number;
  missingClockOut: boolean;
  insufficientBreak: boolean;
  /** 訪問の件数。要件 A-11、AC-C30 */
  visitCount: number;
  /** 訪問先の間の移動の時間。働いた時間に含まれる。AC-C30 */
  visitTravelMinutes: number;
}>;

/**
 * 出勤からこの時間が過ぎても退勤が無ければ、打刻漏れとする。受け入れ基準 AC-C14
 * 夜勤で0時を過ぎてまだ働いている人に、印を付けないため
 * 24時間は、長時間の印の16時間（AC-K08）より長く、1回の勤務では届かない長さとして決めた
 */
export const missingClockOutAfterMinutes = 24 * 60;

/** 出勤から24時間が過ぎても、最後の打刻が退勤でないか */
function isMissingClockOut(input: DayInput) {
  if (input.punches.at(-1)?.kind === PunchKind.clockOut) return false;
  const clockIn = input.punches.findLast((p) => p.kind === PunchKind.clockIn);
  if (!clockIn) return false;
  const elapsed =
    new Date(input.now).getTime() - new Date(clockIn.punchedAt).getTime();
  return elapsed >= missingClockOutAfterMinutes * 60_000;
}

const isManager = (style: WorkStyle) => style.kind === WorkStyleKind.manager;

const businessOffset = "+09:00";

/** 暦日の0時から24時。日本の時刻 */
export function calendarDayOf(date: string): Interval {
  const startOf = (d: string) =>
    new Date(`${d}T00:00:00${businessOffset}`).getTime();
  return { start: startOf(date), end: startOf(addDays(date, 1)) };
}

/**
 * 働いた時間のうち、その区分の暦日に入る分。休日は暦日の0時から24時で数える
 * 根拠：昭23.4.5 基発535号、平6.5.31 基発331号。AC-C16、AC-C17
 */
function minutesOnDayType(
  input: DayInput,
  work: readonly Interval[],
  dayType: DayType,
) {
  const days = [input.date, addDays(input.date, 1)]
    .filter((date) => input.dayTypeOf(date) === dayType)
    .map(calendarDayOf);
  return minutesOf(intersect(work, days));
}

function workingMinutesOf(
  input: DayInput,
  dayType: DayType,
  actualMinutes: number,
) {
  const usesDeemed =
    input.style.kind === WorkStyleKind.discretionary &&
    dayType === DayType.workday &&
    actualMinutes > 0;
  return usesDeemed ? input.style.deemedMinutes : actualMinutes;
}

const isVariable = (style: WorkStyle) => isVariableKind(style.kind);

/**
 * 1日の法定外の基準。1か月単位の変形は、8時間とその日の所定の大きい方（①）。要件 B-07、AC-B19
 * ほかの勤務形態は8時間
 */
function dailyBaseOf(style: WorkStyle) {
  return isVariable(style)
    ? Math.max(legalDailyMinutes, style.scheduledMinutes)
    : legalDailyMinutes;
}

/** 法定休日の分を除いた労働時間。法定外は、この時間で数える */
function dailyOvertimeOf(input: DayInput, countedMinutes: number) {
  const exempt =
    isManager(input.style) || input.style.kind === WorkStyleKind.flex;
  return exempt ? 0 : Math.max(0, countedMinutes - dailyBaseOf(input.style));
}

function scheduledExcessOf(
  input: DayInput,
  dayType: DayType,
  countedMinutes: number,
) {
  const usesSchedule =
    dayType === DayType.workday &&
    (input.style.kind === WorkStyleKind.fixed ||
      input.style.kind === WorkStyleKind.shift ||
      isVariable(input.style));
  if (!usesSchedule) return 0;
  const withinLegal = Math.min(countedMinutes, legalDailyMinutes);
  return Math.max(0, withinLegal - input.style.scheduledMinutes);
}

function requiredBreakMinutes(actualMinutes: number) {
  return (
    breakRules.find((rule) => actualMinutes > rule.overMinutes)
      ?.requiredMinutes ?? 0
  );
}

/**
 * 1日の時間を1分単位で計算する。週40時間の分は calculateMonth で足す
 * 計算の基準は受け入れ基準 AC-C01〜AC-C18 による
 */
export function calculateDay(input: DayInput): DailyResult {
  const { work, rest } = splitIntervals(input.punches);
  const dayType = input.dayTypeOf(input.date);
  const actualMinutes = minutesOf(work);
  const breakMinutes = minutesOf(rest);
  const workingMinutes = workingMinutesOf(input, dayType, actualMinutes);
  const legalHolidayWork = minutesOnDayType(input, work, DayType.legalHoliday);
  const countedMinutes = Math.max(0, workingMinutes - legalHolidayWork);
  const managed = !isManager(input.style);
  return {
    date: input.date,
    dayType,
    actualMinutes,
    workingMinutes,
    breakMinutes,
    scheduledExcessMinutes: scheduledExcessOf(input, dayType, countedMinutes),
    legalOvertimeMinutes: dailyOvertimeOf(input, countedMinutes),
    nightMinutes: minutesOf(intersect(work, nightWindowsAround(input.date))),
    legalHolidayMinutes: managed ? legalHolidayWork : 0,
    scheduledHolidayMinutes: managed
      ? minutesOnDayType(input, work, DayType.scheduledHoliday)
      : 0,
    missingClockOut: isMissingClockOut(input),
    insufficientBreak:
      !isManager(input.style) &&
      breakMinutes < requiredBreakMinutes(actualMinutes),
    ...visitSummaryOf(input.punches),
  };
}

/**
 * 週40時間を掛ける勤務形態。裁量労働も、みなし時間は第32条の労働時間として数えるので掛ける
 * 労働日はみなし時間、所定休日は実際に働いた時間で週に足す（workingMinutes）。第38条の3、労働基準法施行規則第24条の2の2
 * 法令と機能の対応表の L-09。受け入れ基準 AC-C26
 */
const usesWeeklyLimit = (style: WorkStyle) =>
  style.kind === WorkStyleKind.fixed ||
  style.kind === WorkStyleKind.shift ||
  style.kind === WorkStyleKind.discretionary;

/**
 * 週の法定外にした分を、その日の所定外から引く。所定外は法定内の時間なので、同じ分を両方に数えない
 * 週の法定外は、その日の最後に働いた分。所定外も、その日の法定の8時間までの最後の分なので、重なるのは小さい方
 * 受け入れ基準 AC-C25。給与で、同じ分に所定外の賃金と法定外の割増賃金を二重に払わないため
 */
const withoutWeeklyOverlap = (day: DailyResult, weekly: number) => ({
  scheduledExcessMinutes:
    day.scheduledExcessMinutes - Math.min(day.scheduledExcessMinutes, weekly),
  legalOvertimeMinutes: day.legalOvertimeMinutes + weekly,
});

/** 週40時間を超えた分を、超えた日の法定外に足す。日ごとの法定外は数えない */
function applyWeeklyLimit(days: readonly DailyResult[]) {
  const totals = new Map<string, number>();
  return days.map((day) => {
    const week = weekStartOf(day.date);
    const before = totals.get(week) ?? 0;
    const counted = day.workingMinutes - day.legalHolidayMinutes;
    const after = before + counted - day.legalOvertimeMinutes;
    totals.set(week, after);
    const weekly = Math.max(0, after - Math.max(before, legalWeeklyMinutes));
    return { ...day, ...withoutWeeklyOverlap(day, weekly) };
  });
}

/**
 * 1か月単位の変形とフレックスの総枠。40時間×暦日数÷7を、分未満で切り捨てる
 * 31日は177時間8分。第32条の2、第32条の3、昭63.1.1 基発1号
 */
export const periodFrameMinutesOf = (days: number) =>
  Math.floor((legalWeeklyMinutes * days) / daysPerWeek);

/**
 * 週の基準。40時間と、その週に特定した所定の合計の大きい方（②）。期間の端の週は40時間を日数で按分する
 * 法定休日に割り当てた所定は合計に入れない。法定休日の労働は第35条の休日労働で、第32条の労働時間ではないため。
 * 入れると週の基準が上がり、ほかの日の法定外が少なく出る。受け入れ基準 AC-B24
 * 特定した所定（specifiedOf）がある時は、それで数える。振替の前に特定した所定で、振替で区分が変わっても変えない。AC-B26
 */
function weeklyBaseOf(
  days: readonly DailyResult[],
  scheduledOf: ScheduledOf,
  specifiedOf: ScheduledOf | undefined,
) {
  const prorated = periodFrameMinutesOf(days.length);
  const scheduled =
    specifiedOf === undefined
      ? days
          .filter((d) => d.dayType !== DayType.legalHoliday)
          .reduce((total, d) => total + scheduledOf(d.date), 0)
      : days.reduce((total, d) => total + specifiedOf(d.date), 0);
  return Math.max(prorated, scheduled);
}

type ScheduledOf = (date: string) => number;

/**
 * 1か月単位の変形の、週（②）と期間（③）の法定外を足す。日（①）の分は calculateDay で数えた
 * 週は日曜から土曜で、変形期間の中の日だけを数える。週の基準を超えた分を、超えた日の法定外に足す
 * 期間の総枠（40時間×暦日数÷7、分未満は切り捨て）を超えた分を、期間の最後の日の法定外に足す
 * 要件 B-07、受け入れ基準 AC-B20、AC-B21、AC-B23
 * 期間の端の週の按分は、一次資料で確かめていない解釈（docs/design/calculation-foundation.md）
 */
type VariableOptions = Readonly<{
  /** 週の基準。無い時は、その週の日で weeklyBaseOf を使う */
  weekBaseOf?: ((week: string) => number) | undefined;
  /** 期間の総枠で数える時の値。期間の最後でない月は undefined */
  frame:
    | Readonly<{
        minutes: number;
        /** 前の月までの、日と週の法定外と法定休日を除いた労働 */
        priorCountedMinutes: number;
        /** この日から後の日の労働を、この月の分として足す */
        countFrom: string;
        /** 総枠を超えた分を足す日。この日か前の最後の日 */
        lastDate: string;
      }>
    | undefined;
}>;

/** 日と週の法定外と、法定休日を除いた労働。期間の総枠と比べる分 */
export const variableCountedMinutesOf = (days: readonly DailyResult[]) =>
  sum(
    days,
    (d) => d.workingMinutes - d.legalHolidayMinutes - d.legalOvertimeMinutes,
  );

function applyVariableLimits(
  days: readonly DailyResult[],
  scheduledOf: ScheduledOf,
  specifiedOf: ScheduledOf | undefined,
  options: VariableOptions = {
    frame: {
      minutes: periodFrameMinutesOf(days.length),
      priorCountedMinutes: 0,
      countFrom: days[0]?.date ?? "",
      lastDate: days.at(-1)?.date ?? "",
    },
  },
) {
  const weeks = new Map<string, DailyResult[]>();
  days.forEach((day) => {
    const week = weekStartOf(day.date);
    weeks.set(week, [...(weeks.get(week) ?? []), day]);
  });
  const bases = new Map(
    [...weeks].map(([week, inWeek]) => [
      week,
      options.weekBaseOf?.(week) ??
        weeklyBaseOf(inWeek, scheduledOf, specifiedOf),
    ]),
  );
  const totals = new Map<string, number>();
  const weekly = days.map((day) => {
    const week = weekStartOf(day.date);
    const base = bases.get(week) ?? legalWeeklyMinutes;
    const before = totals.get(week) ?? 0;
    const counted = day.workingMinutes - day.legalHolidayMinutes;
    const after = before + counted - day.legalOvertimeMinutes;
    totals.set(week, after);
    const excess = Math.max(0, after - Math.max(before, base));
    return { ...day, ...withoutWeeklyOverlap(day, excess) };
  });
  const { frame } = options;
  if (!frame) return weekly;
  const worked =
    frame.priorCountedMinutes +
    variableCountedMinutesOf(weekly.filter((d) => d.date >= frame.countFrom));
  const periodExcess = Math.max(0, worked - frame.minutes);
  const lastIndex = weekly.findLastIndex((d) => d.date <= frame.lastDate);
  const last = weekly[lastIndex];
  if (!last || periodExcess === 0) return weekly;
  const withExcess = weekly.map((day, index) =>
    index === lastIndex
      ? {
          ...day,
          legalOvertimeMinutes: day.legalOvertimeMinutes + periodExcess,
        }
      : day,
  );
  return withoutPeriodOverlap(withExcess, periodExcess);
}

/**
 * 期間の総枠を超えた分を、所定外から引く。所定の合計は総枠までなので、総枠を超えた分は所定を超えた時間
 * 期間の最後の日から前へ、所定外のある日から引く。AC-C25 と同じく、同じ分を両方に数えない
 */
function withoutPeriodOverlap(days: readonly DailyResult[], excess: number) {
  let remaining = excess;
  return days
    .toReversed()
    .map((day) => {
      const taken = Math.min(day.scheduledExcessMinutes, remaining);
      remaining -= taken;
      return {
        ...day,
        scheduledExcessMinutes: day.scheduledExcessMinutes - taken,
      };
    })
    .toReversed();
}

export type MonthInput = Readonly<{
  /** 清算期間が1か月を超えるフレックスの、この月の位置と前の月までの実績。無い時は清算期間1か月 */
  flexSettlement?: FlexSettlement | undefined;
  month: string;
  /** その月の分の集計期間。無い時は月の1日から末日。要件 G-04 */
  period?: Period | undefined;
  style: WorkStyle;
  /** その日の勤務形態。シフトの勤務パターンを割り当てた日は、所定がパターンになる。無い時は style */
  styleOn?: ((date: string) => WorkStyle) | undefined;
  dayTypeOf: (date: string) => DayType;
  /**
   * 1か月単位の変形の、期間の前に特定したその日の所定。週の基準（②）に使う。法定休日の日は0
   * 振替で休みにした日も、特定した所定のまま数える（昭63.3.14 基発150号）。無い時は styleOn の所定で、法定休日の日を除いて数える
   */
  specifiedMinutesOf?: ((date: string) => number) | undefined;
  punchesOf: (date: string) => readonly Punch[];
  /** 今の時刻。ISO 8601。打刻漏れの印に使う */
  now: string;
  /**
   * 副業の管理モデルで、自社が後から契約した（使用者B）か。true なら、法定休日の分を除く労働時間をすべて法定外にする
   * 管理監督者は労働時間の規定から外れるため変えない。第38条第1項、第41条。要件 C-09、AC-C28
   */
  laterContract?: boolean | undefined;
  /**
   * 1年単位の変形の対象期間。在籍した日に切った期間と、前の月までの実績。要件 B-08
   * 週は対象期間の中で月をまたいで数え、総枠を超えた分は最後の月（退職した月）に数える
   */
  variablePeriod?: VariablePeriod | undefined;
}>;

/** 管理モデルの後の会社（使用者B）は、自社の労働時間をすべて法定外にする。所定外は法定外に含めるので0 */
function allAsOvertime(days: readonly DailyResult[]): DailyResult[] {
  return days.map((day) => ({
    ...day,
    scheduledExcessMinutes: 0,
    legalOvertimeMinutes: Math.max(
      0,
      day.workingMinutes - day.legalHolidayMinutes,
    ),
  }));
}

export type MonthlyResult = Readonly<{
  month: string;
  days: readonly DailyResult[];
  workDays: number;
  actualMinutes: number;
  workingMinutes: number;
  scheduledExcessMinutes: number;
  legalOvertimeMinutes: number;
  /** 法定外のうち、月60時間を超えた時間 */
  overSixtyHoursMinutes: number;
  nightMinutes: number;
  /** 深夜を含む勤務の日数。要件 F-10、AC-F23 */
  nightWorkDays: number;
  /** 訪問の件数と、訪問先の間の移動の時間。要件 A-11、AC-C30 */
  visitCount: number;
  visitTravelMinutes: number;
  legalHolidayMinutes: number;
  scheduledHolidayMinutes: number;
}>;

function datesBetween(first: string, last: string): string[] {
  return first > last ? [] : [first, ...datesBetween(addDays(first, 1), last)];
}

const sum = (days: readonly DailyResult[], pick: (d: DailyResult) => number) =>
  days.reduce((total, day) => total + pick(day), 0);

/** フレックスの総労働。法定休日の分は除く */
export const flexWorkedMinutesOf = (days: readonly DailyResult[]) =>
  sum(days, (d) => d.workingMinutes - d.legalHolidayMinutes);

/**
 * フレックスは、月の総労働が法定の総枠を超えた分を法定外とする
 * 清算期間が1か月を超える時は、週平均50時間と期間の総枠で数える（flex-settlement.ts）
 */
function flexExcessOf(input: MonthInput, days: readonly DailyResult[]) {
  if (input.style.kind !== WorkStyleKind.flex) return 0;
  const worked = flexWorkedMinutesOf(days);
  const monthDays = daysOf(periodOf(input));
  if (input.flexSettlement) {
    return flexMonthExcessOf(
      input.flexSettlement,
      worked,
      monthDays,
      periodFrameMinutesOf,
    );
  }
  return Math.max(0, worked - periodFrameMinutesOf(monthDays));
}

const periodOf = (input: MonthInput) =>
  input.period ?? closingPeriodOf(input.month, undefined);

/**
 * 1年単位の変形の、日、週、対象期間の法定外。数え方は1か月単位と同じ3段（S-44）
 * 週は対象期間の中の日曜から土曜で、月をまたいでも続けて数える。前の月の日は前の月の分として計算し直すだけで、この月には出さない
 * 週の基準は、対象期間の中のその週の日（次の月の日も入れる）の所定の合計と、40時間を日数で按分した値の大きい方
 */
function yearlyLimitsOf(
  input: MonthInput,
  computed: readonly DailyResult[],
  scheduledOf: ScheduledOf,
) {
  const variable = input.variablePeriod!;
  const { first, last } = periodOf(input);
  const inScope = computed.filter(
    (d) => d.date >= variable.first && d.date <= variable.last,
  );
  const weekBaseOf = (week: string) => {
    const dates = Array.from({ length: daysPerWeek }, (_, i) =>
      addDays(week, i),
    ).filter((date) => date >= variable.first && date <= variable.last);
    const specifiedOf = input.specifiedMinutesOf;
    const scheduled =
      specifiedOf === undefined
        ? dates
            .filter((date) => input.dayTypeOf(date) !== DayType.legalHoliday)
            .reduce((total, date) => total + scheduledOf(date), 0)
        : dates.reduce((total, date) => total + specifiedOf(date), 0);
    return Math.max(periodFrameMinutesOf(dates.length), scheduled);
  };
  const limited = applyVariableLimits(inScope, scheduledOf, undefined, {
    weekBaseOf,
    frame: variable.isLast
      ? {
          minutes: periodFrameMinutesOf(
            daysOf({ first: variable.first, last: variable.last }),
          ),
          priorCountedMinutes: variable.priorCountedMinutes,
          countFrom: first,
          lastDate: last,
        }
      : undefined,
  });
  const byDate = new Map(limited.map((d) => [d.date, d]));
  return computed
    .filter((d) => d.date >= first)
    .map((d) => byDate.get(d.date) ?? d);
}

/** 月の勤務を計算する。週40時間のため、期間の初日を含む週の日曜から計算する */
export function calculateMonth(input: MonthInput): MonthlyResult {
  const { first, last } = periodOf(input);
  const computed = datesBetween(weekStartOf(first), last).map((date) =>
    calculateDay({
      date,
      dayTypeOf: input.dayTypeOf,
      style: input.styleOn?.(date) ?? input.style,
      punches: input.punchesOf(date),
      now: input.now,
    }),
  );
  const scheduledOf = (date: string) =>
    (input.styleOn?.(date) ?? input.style).scheduledMinutes;
  const calculated = input.variablePeriod
    ? yearlyLimitsOf(input, computed, scheduledOf)
    : isVariable(input.style)
      ? applyVariableLimits(
          computed.filter((d) => d.date >= first),
          scheduledOf,
          input.specifiedMinutesOf,
        )
      : (usesWeeklyLimit(input.style)
          ? applyWeeklyLimit(computed)
          : computed
        ).filter((d) => d.date >= first);
  const later = input.laterContract === true && !isManager(input.style);
  const days = later ? allAsOvertime(calculated) : calculated;
  const legalOvertimeMinutes =
    sum(days, (d) => d.legalOvertimeMinutes) +
    (later ? 0 : flexExcessOf(input, days));
  return {
    month: input.month,
    days,
    workDays: days.filter((d) => d.actualMinutes > 0).length,
    actualMinutes: sum(days, (d) => d.actualMinutes),
    workingMinutes: sum(days, (d) => d.workingMinutes),
    scheduledExcessMinutes: sum(days, (d) => d.scheduledExcessMinutes),
    legalOvertimeMinutes,
    overSixtyHoursMinutes: Math.max(
      0,
      legalOvertimeMinutes - monthlyPremiumThresholdMinutes,
    ),
    nightMinutes: sum(days, (d) => d.nightMinutes),
    nightWorkDays: days.filter(isNightWorkDay).length,
    visitCount: sum(days, (d) => d.visitCount),
    visitTravelMinutes: sum(days, (d) => d.visitTravelMinutes),
    legalHolidayMinutes: sum(days, (d) => d.legalHolidayMinutes),
    scheduledHolidayMinutes: sum(days, (d) => d.scheduledHolidayMinutes),
  };
}
