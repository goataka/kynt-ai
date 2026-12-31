import { useId, useState, type ReactNode } from "react";
import { weekdayNames, weekdayOf } from "../domain/calendar";

export type DayMark = Readonly<{ label: string; needsAttention: boolean }>;

export type DayItem = Readonly<{
  date: string;
  isHoliday: boolean;
  needsAttention: boolean;
  /** 打刻の無い日に、時刻の代わりに出す、休日の区分か、割り当てた勤務パターン。無い時は空 */
  plan: string;
  start: string;
  end: string;
  /** 実労働。働いていない日は空 */
  actual: string;
  marks: readonly DayMark[];
  /** 行を開いた時に出す、名前と値。値が空のものは出さない */
  details: readonly (readonly [label: string, value: string])[];
  /** 閉じたままで押せる操作（申請へ）。ある日は、実労働の代わりに右に置く */
  request: ReactNode;
  /** 行を開いてから押す操作（欠勤にする、欠勤を取り消す） */
  decisions: ReactNode;
}>;

/** 目で見る日付は月と日だけにし、年は上の月の欄に任せる。読み上げには年も残す（AC-K84） */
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

/** 状態の印。手を打つ要る印（要確認）は注意の色、休暇や遅刻などの知らせは灰色で分ける（AC-K57） */
export function DayMarks({ marks }: Readonly<{ marks: readonly DayMark[] }>) {
  return marks.map(({ label, needsAttention }, index) => (
    <span key={label}>
      {index > 0 && <span className="sr-only">、</span>}
      <span
        className={needsAttention ? "day-mark day-mark-attention" : "day-mark"}
      >
        {label}
      </span>
    </span>
  ));
}

/**
 * スマートフォンの勤務表。1日を1行にし、行を押すと、休憩、法定外、深夜などと、できる操作が下に開く。AC-K84、AC-K109
 * 表のままだと、右の列を見るのに横に動かし、直す理由と日付を一緒に読めなかった
 */
export function TimesheetDayList({
  label,
  days,
}: Readonly<{ label: string; days: readonly DayItem[] }>) {
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const id = useId();
  const toggle = (date: string) => {
    const next = new Set(opened);
    if (!next.delete(date)) next.add(date);
    setOpened(next);
  };
  return (
    <ul className="day-list" aria-label={label}>
      {days.map((day) => {
        const isOpen = opened.has(day.date);
        const detailId = `${id}-${day.date}`;
        const hasTimes = day.start !== "" || day.end !== "";
        return (
          <li
            key={day.date}
            tabIndex={day.needsAttention ? -1 : undefined}
            className={[
              "day-item",
              day.needsAttention ? "needs-attention" : "",
              day.isHoliday ? "holiday-row" : "",
            ]
              .filter(Boolean)
              .join(" ")}
          >
            <button
              type="button"
              className="day-toggle"
              aria-expanded={isOpen}
              aria-controls={isOpen ? detailId : undefined}
              onClick={() => toggle(day.date)}
            >
              <span className="day-date">
                <DayLabel date={day.date} />
              </span>
              {hasTimes ? (
                <span className="day-times">
                  <span className="sr-only">出勤</span>
                  {day.start}
                  <span aria-hidden="true"> 〜 </span>
                  <span className="sr-only">、退勤</span>
                  {day.end}
                </span>
              ) : (
                day.plan !== "" && <span className="day-plan">{day.plan}</span>
              )}
              {!day.request && day.actual !== "" && (
                <span className="day-actual">
                  <span className="sr-only">実労働</span>
                  {day.actual}
                </span>
              )}
              {day.marks.length > 0 && (
                <span
                  className={
                    hasTimes || day.plan !== ""
                      ? "day-marks day-marks-below"
                      : "day-marks"
                  }
                >
                  {day.needsAttention && (
                    <span className="sr-only">要確認：</span>
                  )}
                  <DayMarks marks={day.marks} />
                </span>
              )}
            </button>
            {day.request}
            {isOpen && (
              <div className="day-detail" id={detailId}>
                <dl>
                  {day.details
                    .filter(([, value]) => value !== "")
                    .map(([name, value]) => (
                      <div key={name}>
                        <dt>{name}</dt>
                        <dd>{value}</dd>
                      </div>
                    ))}
                </dl>
                {day.decisions}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
