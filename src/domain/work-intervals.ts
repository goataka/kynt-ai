import { PunchKind, type Punch } from "./punch";

export type Interval = Readonly<{ start: number; end: number }>;

const millisecondsPerMinute = 60_000;

export function minutesOf(intervals: readonly Interval[]) {
  const milliseconds = intervals.reduce((sum, i) => sum + (i.end - i.start), 0);
  return Math.floor(milliseconds / millisecondsPerMinute);
}

/** この打刻から次の打刻までは働いた時間。訪問の開始と終了の後も、仕事と移動の時間として数える（AC-C30、L-58） */
const workOpeners = new Set<PunchKind>([
  PunchKind.clockIn,
  PunchKind.breakEnd,
  PunchKind.visitStart,
  PunchKind.visitEnd,
]);

/** 時刻の順に並んだ1日の打刻を、働いた区間と休憩の区間に分ける */
export function splitIntervals(punches: readonly Punch[]) {
  const pairs = punches.slice(1).flatMap((punch, index) => {
    const previous = punches[index];
    return previous ? [{ previous, punch }] : [];
  });
  const toInterval = ({
    previous,
    punch,
  }: (typeof pairs)[number]): Interval => ({
    start: new Date(previous.punchedAt).getTime(),
    end: new Date(punch.punchedAt).getTime(),
  });
  return {
    work: pairs
      .filter(({ previous }) => workOpeners.has(previous.kind))
      .map(toInterval),
    rest: pairs
      .filter(({ previous }) => previous.kind === PunchKind.breakStart)
      .map(toInterval),
  };
}

/** 2つの区間の集まりの重なり */
export function intersect(
  a: readonly Interval[],
  b: readonly Interval[],
): Interval[] {
  return a.flatMap((x) =>
    b
      .map((y) => ({
        start: Math.max(x.start, y.start),
        end: Math.min(x.end, y.end),
      }))
      .filter((i) => i.start < i.end),
  );
}
