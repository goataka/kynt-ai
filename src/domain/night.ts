import { addDays } from "./calendar";
import type { Interval } from "./work-intervals";

const nightStart = "22:00";
const nightEnd = "05:00";
const businessOffset = "+09:00";

function instantOf(date: string, time: string) {
  return new Date(`${date}T${time}:00${businessOffset}`).getTime();
}

/** 勤務の日の前の夜から、2日後の朝までの深夜の時間帯。22時から翌5時 */
export function nightWindowsAround(workDate: string): readonly Interval[] {
  return [-1, 0, 1].map((offset) => {
    const date = addDays(workDate, offset);
    return {
      start: instantOf(date, nightStart),
      end: instantOf(addDays(date, 1), nightEnd),
    };
  });
}
