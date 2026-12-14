import { addDays, daysInMonth } from "./calendar";

/** 集計する期間。両端の日を含む */
export type Period = Readonly<{ first: string; last: string }>;

/** 締め日に選べる最も遅い日。29日から31日は月によって無いので、月末締めを使う */
export const latestClosingDay = 28;

/** 締め日の値の問題。無ければ空 */
export function closingDayProblemOf(closingDay: number | undefined) {
  if (closingDay === undefined) return undefined;
  return Number.isInteger(closingDay) &&
    closingDay >= 1 &&
    closingDay <= latestClosingDay
    ? undefined
    : `締め日は1日から${latestClosingDay}日まで、または月末にしてください。`;
}

/**
 * その月の分の集計期間。要件 G-04、受け入れ基準 AC-G05
 * 締め日が無い時は月末締めで、その月の1日から末日
 * 締め日が20日なら、前の月の21日からその月の20日をその月の分とする（締め日のある月の分とする、一般的な数え方）
 */
export function closingPeriodOf(
  month: string,
  closingDay: number | undefined,
): Period {
  if (closingDay === undefined) {
    return {
      first: `${month}-01`,
      last: `${month}-${String(daysInMonth(month)).padStart(2, "0")}`,
    };
  }
  const last = `${month}-${String(closingDay).padStart(2, "0")}`;
  const previousMonthLast = addDays(`${month}-01`, -1);
  const first = addDays(
    `${previousMonthLast.slice(0, 7)}-${String(closingDay).padStart(2, "0")}`,
    1,
  );
  return { first, last };
}

/** 期間の日数 */
export function daysOf(period: Period) {
  const ms =
    new Date(`${period.last}T00:00:00Z`).getTime() -
    new Date(`${period.first}T00:00:00Z`).getTime();
  return Math.round(ms / 86_400_000) + 1;
}

/** その日が期間に入るか */
export const isWithin = (date: string, period: Period) =>
  date >= period.first && date <= period.last;

/** その日がどの月の分か。締め日より後の日は次の月の分 */
export function monthOfDate(date: string, closingDay: number | undefined) {
  const month = date.slice(0, "YYYY-MM".length);
  if (closingDay === undefined || Number(date.slice(-2)) <= closingDay) {
    return month;
  }
  return addDays(`${month}-28`, 7).slice(0, "YYYY-MM".length);
}
