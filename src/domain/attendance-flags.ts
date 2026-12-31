import type { AttendanceRequest } from "./request";
import { RequestKind, RequestStatus } from "./request";
import { DayType } from "./calendar";
import type { DailyResult } from "./time-calculation";
import { hasSetHours, type WorkStyle } from "./work-style";

/**
 * 1日の実労働が16時間を超えたら長時間の印を付ける。打刻は上限で切らない
 * 受け入れ基準 AC-K08、法令と機能の対応表の L-33（申告できる時間に上限を設けない）
 */
export const longWorkMinutes = 16 * 60;

/**
 * 残業の申請と、打刻による所定外の時間が30分以上違えば乖離の印を付ける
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
  if (!hasSetHours(style.kind) || day.date >= today || day.missingClockOut) {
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

/** 年次有給休暇、子の看護等休暇、介護休暇、代休で休むはずの時間に働いた時に出す印。休んだことにならず、残りだけが減る（不具合 D-111、D-112、AC-E51、AC-E52） */
export const workedRestLabel = "休暇の日に勤務";

/** 出勤日なのに打刻も休暇も無い過ぎた日に出す印。欠勤かどうかは会社の決まりで決めるので、記録が無いことだけを示す */
export const unrecordedLabel = "記録なし";

/**
 * 出勤日に、打刻も休暇も無いまま過ぎた日か。勤務表の空欄が、欠勤か、有休か、打刻を忘れたのかを迷わないようにする
 * 利用者：人事・労務と上長、本人。出どころ：外部の利用者 Muse のフィードバック（2026-12-16、勤務表の空欄）
 * 入社の前、退職の後、このシステムを使い始めた日より前、今日とそれより後の日は出さない
 */
export function isUnrecordedWorkday(
  day: DailyResult,
  input: Readonly<{
    today: string;
    hireDate: string;
    retireDate?: string | undefined;
    startedOn?: string | undefined;
    hasPunch: boolean;
    hasLeave: boolean;
  }>,
): boolean {
  return (
    day.dayType === DayType.workday &&
    day.date < input.today &&
    day.date >= input.hireDate &&
    (input.retireDate === undefined || day.date <= input.retireDate) &&
    (input.startedOn === undefined || day.date >= input.startedOn) &&
    !input.hasPunch &&
    !input.hasLeave
  );
}
