import type { AttendanceRequest } from "./request";
import { RequestKind, RequestStatus } from "./request";
import { DayType } from "./calendar";
import type { DailyResult } from "./time-calculation";
import { WorkStyleKind, type WorkStyle } from "./work-style";

/**
 * 暫定：1日の実労働が16時間を超えたら長時間の印を付ける。打刻は上限で切らない
 * 受け入れ基準 AC-K08、法令と機能の対応表の L-33（申告できる時間に上限を設けない）
 */
export const longWorkMinutes = 16 * 60;

/**
 * 暫定：残業の申請と、打刻による所定外の時間が30分以上違えば乖離の印を付ける
 * 受け入れ基準 AC-C15、対応表の L-32（自己申告と在社時間の乖離を調べる）
 */
export const discrepancyMinutes = 30;

/** その日の残業と休日出勤の申請（取り消しと差し戻しを除く） */
export function workRequestsOn(
  date: string,
  requests: readonly AttendanceRequest[],
) {
  return requests.filter(
    (r) =>
      r.targetDate === date &&
      (r.kind === RequestKind.overtime || r.kind === RequestKind.holidayWork) &&
      (r.status === RequestStatus.approved ||
        r.status === RequestStatus.pending),
  );
}

/**
 * 申請した時間と、打刻で所定を超えて働いた時間の乖離
 * 時間を自分で決める勤務形態（フレックス、裁量労働、管理監督者）は所定の時刻が無いので見ない
 * 今日とそれより後の日、打刻漏れの日は、働いた時間が決まっていないので見ない
 */
export function discrepancyOf(
  day: DailyResult,
  style: WorkStyle,
  requests: readonly AttendanceRequest[],
  today: string,
): string | undefined {
  if (
    (style.kind !== WorkStyleKind.fixed &&
      style.kind !== WorkStyleKind.shift) ||
    day.date >= today ||
    day.missingClockOut
  ) {
    return undefined;
  }
  const worked =
    day.dayType === DayType.workday
      ? Math.max(0, day.actualMinutes - style.scheduledMinutes)
      : day.actualMinutes;
  const dayRequests = workRequestsOn(day.date, requests);
  if (dayRequests.length === 0) {
    if (worked < discrepancyMinutes) return undefined;
    return day.dayType === DayType.workday
      ? "残業の申請なし"
      : "休日出勤の申請なし";
  }
  const planned = dayRequests.reduce((s, r) => s + (r.plannedMinutes ?? 0), 0);
  if (dayRequests.some((r) => r.plannedMinutes === undefined)) return undefined;
  const gap = worked - planned;
  if (gap >= discrepancyMinutes) return `申請より${gap}分長い`;
  if (-gap >= discrepancyMinutes) return `申請より${-gap}分短い`;
  return undefined;
}

/** 勤務表の状態の欄に出す印。today は今日の日付（日本の日付） */
export function flagsOf(
  day: DailyResult,
  style: WorkStyle,
  requests: readonly AttendanceRequest[],
  today: string,
): string[] {
  return [
    day.missingClockOut ? "打刻漏れ" : undefined,
    day.insufficientBreak ? "休憩不足" : undefined,
    day.actualMinutes > longWorkMinutes ? "長時間" : undefined,
    discrepancyOf(day, style, requests, today),
  ].filter((flag) => flag !== undefined);
}
