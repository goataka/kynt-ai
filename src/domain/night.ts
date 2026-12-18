import { addDays } from "./calendar";
import type { Interval } from "./work-intervals";

const nightStart = "22:00";
const nightEnd = "05:00";
const businessOffset = "+09:00";

function instantOf(date: string, time: string) {
  return new Date(`${date}T${time}:00${businessOffset}`).getTime();
}

// 日付だけで決まるので、一度求めた日は覚えておく。人数分の月の計算で同じ日を何度も求めるため。docs/references/data-volume.md
const windowsByDate = new Map<string, readonly Interval[]>();

/** 勤務の日の前の夜から、2日後の朝までの深夜の時間帯。22時から翌5時 */
export function nightWindowsAround(workDate: string): readonly Interval[] {
  const known = windowsByDate.get(workDate);
  if (known) return known;
  const windows = [-1, 0, 1].map((offset) => {
    const date = addDays(workDate, offset);
    return {
      start: instantOf(date, nightStart),
      end: instantOf(addDays(date, 1), nightEnd),
    };
  });
  windowsByDate.set(workDate, windows);
  return windows;
}

/**
 * 深夜業（22時から翌5時の労働）に常時従事する人の目安。月4回以上で、6か月以内ごとに1回の健康診断（特定業務従事者の健康診断）の対象になる
 * 根拠：労働安全衛生規則第45条、第13条第1項第3号ヌ。常時従事は週1回以上か月4回以上とする行政解釈による。L-57
 */
export const nightWorkDaysForHealthCheck = 4;

/**
 * 深夜を含む勤務が続いた時に知らせる日数。日本看護協会の「看護職の夜勤・交代制勤務に関するガイドライン」の、連続の夜勤は2回までの目安に合わせ、3日続くと知らせる
 * 法令の数字ではなく、AIの判断。要件 F-10、AC-F24
 */
export const nightStreakDaysToWarn = 3;

/** 深夜を含む勤務の日。その日に始めた勤務に、22時から翌5時の時間が1分でもある日 */
export const isNightWorkDay = (day: Readonly<{ nightMinutes: number }>) =>
  day.nightMinutes > 0;

/**
 * 深夜を含む勤務が暦の上で続いた、いちばん長い並び。days は日付の古い順
 * 同じ長さなら後の並びを返す。endingFrom を渡すと、最後の日がその日以後の並びだけを比べる。並びが無い時は undefined
 */
export function longestNightStreakOf(
  days: readonly Readonly<{ date: string; nightMinutes: number }>[],
  endingFrom = "",
): Readonly<{ days: number; lastDate: string }> | undefined {
  let best: { days: number; lastDate: string } | undefined;
  let current: { days: number; lastDate: string } | undefined;
  for (const day of days) {
    if (!isNightWorkDay(day)) {
      current = undefined;
      continue;
    }
    current =
      current !== undefined && addDays(current.lastDate, 1) === day.date
        ? { days: current.days + 1, lastDate: day.date }
        : { days: 1, lastDate: day.date };
    if (current.lastDate < endingFrom) continue;
    if (best === undefined || current.days >= best.days) best = current;
  }
  return best;
}
