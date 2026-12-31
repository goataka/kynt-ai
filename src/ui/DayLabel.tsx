import { weekdayNames, weekdayOf } from "../domain/calendar";

/** 目で見る日付は「12/3（木）」と月、日、曜日にする。読み上げには年も残す（AC-K84） */
export function DayLabel({ date }: Readonly<{ date: string }>) {
  const weekday = weekdayOf(date);
  return (
    <>
      <span className="sr-only">{date}</span>
      <span
        aria-hidden="true"
        className={weekday === 0 ? "day-sunday" : undefined}
      >
        {`${Number(date.slice(5, 7))}/${Number(date.slice(8))}（${weekdayNames[weekday]}）`}
      </span>
    </>
  );
}
