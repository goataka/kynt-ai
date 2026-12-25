import { addDays } from "./calendar";
import { toBusinessDate } from "./business-date";
import { PunchKind, type Punch } from "./punch";

const millisecondsPerMinute = 60_000;

export type DailyWorkTime = Readonly<{
  date: string;
  firstClockIn: string | undefined;
  lastClockOut: string | undefined;
  workMinutes: number;
  breakMinutes: number;
}>;

function minutesBetween(start: string, end: string) {
  const milliseconds = new Date(end).getTime() - new Date(start).getTime();
  return Math.floor(milliseconds / millisecondsPerMinute);
}

const openingKinds = new Set<PunchKind>([
  PunchKind.clockIn,
  PunchKind.breakEnd,
  PunchKind.visitStart,
  PunchKind.visitEnd,
]);
const breakClosingKind = PunchKind.breakEnd;

/** 打刻の並びから、働いた区間と休憩の区間の分を足し合わせる */
function sumMinutes(punches: readonly Punch[]) {
  return punches.slice(1).reduce(
    (total, punch, index) => {
      const previous = punches[index];
      if (!previous) return total;
      const minutes = minutesBetween(previous.punchedAt, punch.punchedAt);
      if (punch.kind === breakClosingKind) {
        return { ...total, breakMinutes: total.breakMinutes + minutes };
      }
      return openingKinds.has(previous.kind)
        ? { ...total, workMinutes: total.workMinutes + minutes }
        : total;
    },
    { workMinutes: 0, breakMinutes: 0 },
  );
}

/**
 * 1日の働いた時間と休憩の時間を1分単位で計算する。丸めはしない
 * 日をまたぐ勤務は、出勤した日の勤務として扱う（昭63.1.1 基発1号の継続勤務の扱い）。要件 C-04
 */
export function summarizeDay(
  date: string,
  punches: readonly Punch[],
): DailyWorkTime {
  const sorted = [...punches].sort((a, b) =>
    a.punchedAt.localeCompare(b.punchedAt),
  );
  return {
    date,
    firstClockIn: sorted.find((p) => p.kind === PunchKind.clockIn)?.punchedAt,
    lastClockOut: sorted.findLast((p) => p.kind === PunchKind.clockOut)
      ?.punchedAt,
    ...sumMinutes(sorted),
  };
}

/**
 * 打刻を勤務の日ごとに分ける。休憩と退勤は、直前の出勤の日に付ける（C-04）
 * ただし、出勤の無い次の日以後の打刻は、前の勤務が退勤で終わっている時と、前の勤務の日の2日後以後の時は、
 * その打刻の日の勤務にする。出勤の打刻を忘れた日の退勤が、前の日の行に「翌」で入らないようにする（D-065）
 * keepUntil までの勤務の日（本人の確定、上長の承認、締めの済んだ月）は、この決まりの前の分け方のままにする。
 * 版を上げただけで、確定や締めの済んだ月の集計が変わらないようにするため（D-065）
 */
export function groupByWorkDate(punches: readonly Punch[], keepUntil?: string) {
  const sorted = [...punches].sort((a, b) =>
    a.punchedAt.localeCompare(b.punchedAt),
  );
  const groups = new Map<string, Punch[]>();
  let currentDate: string | undefined;
  for (const punch of sorted) {
    const date = toBusinessDate(punch.punchedAt);
    const ended =
      currentDate !== undefined &&
      date > currentDate &&
      (keepUntil === undefined || currentDate > keepUntil) &&
      (groups.get(currentDate)?.at(-1)?.kind === PunchKind.clockOut ||
        date > addDays(currentDate, 1));
    if (
      punch.kind === PunchKind.clockIn ||
      currentDate === undefined ||
      ended
    ) {
      currentDate = date;
    }
    groups.set(currentDate, [...(groups.get(currentDate) ?? []), punch]);
  }
  return groups;
}
