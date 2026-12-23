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
