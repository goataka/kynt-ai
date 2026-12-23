import { PunchKind, type Punch } from "./punch";
import type { CompanySettings } from "./company-settings";

/**
 * 休息の時間（勤務間インターバル）の初めの値。11時間
 * 労働時間等設定改善法第2条の努力義務。条文に時間数は無く、厚生労働省の手引きは9時間と11時間を例に挙げる
 * 長い方を初めの値にし、会社で短くできるようにする。要件 C-07、受け入れ基準 AC-C22、対応表の L-50
 */
export const defaultRestIntervalMinutes = 11 * 60;

/** 休息が足りない日の、勤務表の印 */
export const restShortageLabel = "休息不足";

/** 休息の時間に入れられる最も長い時間。1日より長い休息は、毎日の勤務では測れないため */
export const longestRestIntervalMinutes = 24 * 60;

/** 会社の休息の時間。無い時は11時間として読む。0は使わない */
export const restIntervalOf = (settings: CompanySettings) =>
  settings.restIntervalMinutes ?? defaultRestIntervalMinutes;

/** 休息の時間として入れられるか。0分から24時間まで、分の単位 */
export function restIntervalProblemOf(minutes: number) {
  if (
    !Number.isInteger(minutes) ||
    minutes < 0 ||
    minutes > longestRestIntervalMinutes
  ) {
    return "休息の時間は、0時間から24時間の間で入れてください。0にすると使いません。";
  }
  return undefined;
}

const minutesBetween = (from: string, to: string) =>
  Math.floor((Date.parse(to) - Date.parse(from)) / 60_000);

/**
 * 休息が足りない日と、その日の休息の時間（分）
 * 前の勤務の最後の退勤から、その日の最初の出勤までを測る。前の勤務が日をまたいでも、退勤の時刻で測る
 * 休息の時間が0の時は使わないので、空を返す。要件 C-07、受け入れ基準 AC-C20、AC-C21
 * punchesByDate は勤務の日ごとの打刻（groupByWorkDate の結果）
 */
export function restShortagesOf(
  punchesByDate: ReadonlyMap<string, readonly Punch[]>,
  restIntervalMinutes: number,
): Map<string, number> {
  const shortages = new Map<string, number>();
  if (restIntervalMinutes <= 0) return shortages;
  let lastClockOut: string | undefined;
  const dates = [...punchesByDate.keys()].sort();
  for (const date of dates) {
    const punches = punchesByDate.get(date) ?? [];
    const firstClockIn = punches.find((p) => p.kind === PunchKind.clockIn);
    if (firstClockIn && lastClockOut !== undefined) {
      const rest = minutesBetween(lastClockOut, firstClockIn.punchedAt);
      if (rest >= 0 && rest < restIntervalMinutes) shortages.set(date, rest);
    }
    const clockOut = punches.findLast((p) => p.kind === PunchKind.clockOut);
    if (clockOut) lastClockOut = clockOut.punchedAt;
  }
  return shortages;
}

const minutesOfTime = (time: string) => {
  const [hours = 0, minutes = 0] = time.split(":").map(Number);
  return hours * 60 + minutes;
};

/** 勤務パターンの始まりと終わり。日の0時からの分。終わりが始まり以前なら、次の日に終わる */
type PlannedWork = Readonly<{ startTime: string; endTime: string }>;

/**
 * 組んだシフトで、前の日の勤務の終わりから、その日の勤務の始まりまでの休息が足りない日と、その休息の時間（分）
 * 夜勤明けの直後の早番のように、働く前に気づけるようにする。休息の時間が0の時は使わないので、空を返す
 * dates は古い順の続いた日、patternOf はその日の勤務パターン（無い日は undefined）。前の勤務と重なる日は、負の値で返す。要件 C-12、受け入れ基準 AC-C39、対応表の L-50
 */
export function plannedRestShortagesOf(
  dates: readonly string[],
  patternOf: (date: string) => PlannedWork | undefined,
  restIntervalMinutes: number,
): Map<string, number> {
  const shortages = new Map<string, number>();
  if (restIntervalMinutes <= 0) return shortages;
  dates.forEach((date, index) => {
    const previousDate = dates[index - 1];
    const previous =
      previousDate === undefined ? undefined : patternOf(previousDate);
    const current = patternOf(date);
    if (previous === undefined || current === undefined) return;
    const previousStart = minutesOfTime(previous.startTime);
    const previousEndRaw = minutesOfTime(previous.endTime);
    // 前の日の0時から数えた、前の勤務の終わり。日をまたぐ勤務は次の日に終わる
    const previousEnd =
      previousEndRaw <= previousStart
        ? previousEndRaw + 24 * 60
        : previousEndRaw;
    const rest = 24 * 60 + minutesOfTime(current.startTime) - previousEnd;
    // 前の勤務と重なる時は、休息が負になる。重なりも足りない日として出す
    if (rest < restIntervalMinutes) shortages.set(date, rest);
  });
  return shortages;
}
