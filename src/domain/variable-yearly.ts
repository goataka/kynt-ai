import { addDays, weekStartOf } from "./calendar";
import type { Period } from "./closing";
import { cycleMonthsOf } from "./flex-settlement";
import type { OvertimeAgreement } from "./overtime-agreement";
import { WorkStyleKind, type WorkStyle } from "./work-style";

/**
 * 1年単位の変形労働時間制。労働基準法第32条の4、第32条の4の2、労働基準法施行規則第12条の4
 * 根拠：静岡労働局「1年単位の変形労働時間制」（法令と機能の対応表の S-44）。
 * 時間外労働の考え方と途中採用・退職者の清算も同じページ。月42時間、年320時間は第36条第4項
 * 要件 B-08、受け入れ基準 AC-B32〜AC-B36
 */

const hour = 60;

/** 1週の所定の上限。52時間 */
export const yearlyWeeklyScheduleMaxMinutes = 52 * hour;
/** 対象期間が3か月を超える時の、48時間を超える週の扱い */
export const longWeekThresholdMinutes = 48 * hour;
export const maxConsecutiveLongWeeks = 3;
export const maxLongWeeksPerQuarter = 3;
/** 連続して労働させる日数の上限。特定期間は扱わない */
export const maxConsecutiveWorkDays = 6;
/** 対象期間が3か月を超える時の、1年当たりの労働日数の上限 */
export const workDaysPerYear = 280;
/** 対象期間が3か月を超える時の、36協定の限度時間。第36条第4項 */
export const yearlyVariableOvertimeCaps = {
  monthlyMinutes: 42 * hour,
  yearlyMinutes: 320 * hour,
} as const;
/** 2か月目からの区分期間の労働日と時間は、その期間の初日の30日前までに決める。第32条の4第2項 */
export const sectionFixDaysBefore = 30;

/** 対象期間の月数。1年単位の変形でなければ0 */
export const variablePeriodMonthsOf = (style: WorkStyle) =>
  style.kind === WorkStyleKind.variableYearly
    ? (style.variablePeriodMonths ?? 0)
    : 0;

/** その月を含む対象期間の月。古い順。1年単位の変形でなければ、その月だけ */
export const variablePeriodMonthsFor = (style: WorkStyle, month: string) =>
  cycleMonthsOf(
    variablePeriodMonthsOf(style),
    style.variablePeriodStartMonth,
    month,
  );

/**
 * 変形の人の、その月の割り当てを変えられる最後の日。変形でなければ undefined。first は、その月の締めの期間の初日
 * 1か月単位は期間が始まる前の日まで（昭63.1.1 基発1号）。1年単位は、最初の月は対象期間が始まる前の日まで、
 * 2か月目からはその月の初日の30日前まで（第32条の4第2項）
 */
export function assignmentDeadlineOf(
  style: WorkStyle,
  month: string,
  first: string,
): string | undefined {
  if (style.kind === WorkStyleKind.variableMonthly) return addDays(first, -1);
  if (style.kind !== WorkStyleKind.variableYearly) return undefined;
  const index = variablePeriodMonthsFor(style, month).indexOf(month);
  return addDays(first, index <= 0 ? -1 : -sectionFixDaysBefore);
}

/** 対象期間が3か月を超えるか。労働日数と48時間を超える週と36協定の限度時間が変わる */
export const isLongVariablePeriod = (style: WorkStyle) =>
  variablePeriodMonthsOf(style) > 3;

/**
 * 対象期間が3か月を超える1年単位の変形の人の36協定。月42時間、年320時間を超えない
 * 特別条項の年720時間などは変わらない
 */
export function agreementForStyle(
  agreement: OvertimeAgreement,
  style: WorkStyle,
): OvertimeAgreement {
  if (!isLongVariablePeriod(style)) return agreement;
  return {
    ...agreement,
    monthlyLimitMinutes: Math.min(
      agreement.monthlyLimitMinutes,
      yearlyVariableOvertimeCaps.monthlyMinutes,
    ),
    yearlyLimitMinutes: Math.min(
      agreement.yearlyLimitMinutes,
      yearlyVariableOvertimeCaps.yearlyMinutes,
    ),
  };
}

/** 対象期間が3か月を超える時の労働日数の上限。280日×対象期間の暦日数÷365を、日未満で切り捨てる */
export const workDayLimitOf = (periodDays: number) =>
  Math.floor((workDaysPerYear * periodDays) / 365);

export type ScheduledDay = Readonly<{ date: string; scheduledMinutes: number }>;

const hoursOf = (minutes: number) =>
  `${Math.floor(minutes / 60)}時間${minutes % 60}分`;

/** 日付に月を足す。足した月にその日が無い時は、その月の末日 */
function plusMonths(date: string, months: number) {
  const [year = 0, month = 1, day = 1] = date.split("-").map(Number);
  const index = year * 12 + (month - 1) + months;
  const y = Math.floor(index / 12);
  const m = (index % 12) + 1;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${y}-${String(m).padStart(2, "0")}-${String(Math.min(day, last)).padStart(2, "0")}`;
}

function datesOf(period: Period) {
  const dates: string[] = [];
  for (let date = period.first; date <= period.last; date = addDays(date, 1)) {
    dates.push(date);
  }
  return dates;
}

/** 対象期間の中の週。日曜から土曜で、対象期間の外の日は入れない */
function weeksOf(period: Period, scheduledOn: (date: string) => number) {
  const weeks = new Map<string, { first: string; minutes: number }>();
  datesOf(period).forEach((date) => {
    const week = weekStartOf(date);
    const current = weeks.get(week) ?? { first: date, minutes: 0 };
    weeks.set(week, {
      first: current.first,
      minutes: current.minutes + scheduledOn(date),
    });
  });
  return [...weeks.values()];
}

/**
 * 対象期間の所定（日ごとの勤務パターン）が法令の限度に収まるかを確かめ、収まらない点を返す
 * - 所定の合計は総枠（40時間×暦日数÷7）まで
 * - 1週52時間まで。連続して働く日は6日まで
 * - 対象期間が3か月を超える時は、労働日数は280日×暦日数÷365まで。48時間を超える週は連続3週まで、
 *   起算から3か月ごとに区切った期間で、週の初日の数で3回まで
 * 1日10時間は勤務パターンで確かめる
 */
export function yearlyScheduleProblemsOf(
  period: Period,
  months: number,
  days: readonly ScheduledDay[],
  frameMinutesOf: (days: number) => number,
): string[] {
  const minutesOn = new Map(days.map((d) => [d.date, d.scheduledMinutes]));
  const scheduledOn = (date: string) => minutesOn.get(date) ?? 0;
  const dates = datesOf(period);
  const problems: string[] = [];
  const total = dates.reduce((sum, date) => sum + scheduledOn(date), 0);
  const frame = frameMinutesOf(dates.length);
  if (total > frame) {
    problems.push(
      `対象期間（${period.first}から${period.last}）の所定の合計${hoursOf(total)}が、総枠の${hoursOf(frame)}を超えます（労働基準法第32条の4）。`,
    );
  }
  const weeks = weeksOf(period, scheduledOn);
  const overWeek = weeks.find(
    (w) => w.minutes > yearlyWeeklyScheduleMaxMinutes,
  );
  if (overWeek) {
    problems.push(
      `${overWeek.first}からの週の所定が${hoursOf(overWeek.minutes)}で、1週52時間を超えます（労働基準法施行規則第12条の4）。`,
    );
  }
  let run = 0;
  const longRun = dates.find((date) => {
    run = scheduledOn(date) > 0 ? run + 1 : 0;
    return run > maxConsecutiveWorkDays;
  });
  if (longRun) {
    problems.push(
      `${longRun}で連続して働く日が7日になります。連続して働く日は6日までにしてください（労働基準法施行規則第12条の4）。`,
    );
  }
  if (months <= 3) return problems;
  const workDays = dates.filter((date) => scheduledOn(date) > 0).length;
  const limit = workDayLimitOf(dates.length);
  if (workDays > limit) {
    problems.push(
      `対象期間の労働日が${workDays}日で、上限の${limit}日（280日×${dates.length}日÷365）を超えます（労働基準法施行規則第12条の4）。`,
    );
  }
  let longWeeks = 0;
  const longStreak = weeks.find((w) => {
    longWeeks = w.minutes > longWeekThresholdMinutes ? longWeeks + 1 : 0;
    return longWeeks > maxConsecutiveLongWeeks;
  });
  if (longStreak) {
    problems.push(
      `${longStreak.first}からの週で、所定が48時間を超える週が4週続きます。連続3週までにしてください（労働基準法施行規則第12条の4）。`,
    );
  }
  // 起算の日から3か月ごとの区切り。2026-12-26 起算なら 2027-03-26、2027-06-26 …
  const boundaries = Array.from({ length: 4 }, (_, i) =>
    plusMonths(period.first, (i + 1) * 3),
  );
  const quarterOf = (date: string) =>
    boundaries.filter((boundary) => boundary <= date).length;
  const perQuarter = new Map<number, number>();
  weeks
    .filter((w) => w.minutes > longWeekThresholdMinutes)
    .forEach((w) => {
      const quarter = quarterOf(w.first);
      perQuarter.set(quarter, (perQuarter.get(quarter) ?? 0) + 1);
    });
  const crowded = [...perQuarter].find(
    ([, count]) => count > maxLongWeeksPerQuarter,
  );
  if (crowded) {
    problems.push(
      `起算から${crowded[0] * 3 + 1}か月目からの3か月に、所定が48時間を超える週が${crowded[1]}回あります。3回までにしてください（労働基準法施行規則第12条の4）。`,
    );
  }
  return problems;
}
