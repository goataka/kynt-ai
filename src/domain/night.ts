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
