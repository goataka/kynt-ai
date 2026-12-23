import { toBusinessDate } from "./business-date";
import { PunchKind, type Punch } from "./punch";
import { missingClockOutAfterMinutes } from "./time-calculation";

/**
 * 今日の出勤の状況。要件 M-02、受け入れ基準 AC-M04
 * 休日の人は未出勤に入れず、休日に分ける
 */
export const TodayState = {
  working: "working",
  onBreak: "onBreak",
  left: "left",
  notYet: "notYet",
  onLeave: "onLeave",
  dayOff: "dayOff",
} as const;

export type TodayState = (typeof TodayState)[keyof typeof TodayState];

export const todayStateLabels: Readonly<Record<TodayState, string>> = {
  working: "勤務中",
  onBreak: "休憩中",
  left: "退勤",
  notYet: "未出勤",
  onLeave: "休暇",
  dayOff: "休日",
};

/** 一覧に出す順 */
export const todayStateOrder: readonly TodayState[] = [
  TodayState.working,
  TodayState.onBreak,
  TodayState.left,
  TodayState.notYet,
  TodayState.onLeave,
  TodayState.dayOff,
];

export type TodayInput = Readonly<{
  /** その人の打刻。並びは問わない */
  punches: readonly Punch[];
  /** 今の時刻。ISO 8601 */
  now: string;
  /** 今日に承認された休暇があるか */
  hasLeave: boolean;
  /** 今日がその人の出勤日か。休日やシフトの割り当てが無い日は false */
  isWorkday: boolean;
}>;

/**
 * 1人の今日の状況
 * 最後の打刻が出勤か休憩の終了なら勤務中、休憩の開始なら休憩中。夜勤で0時を過ぎても続く
 * ただし出勤から24時間が過ぎたものは打刻漏れとして、勤務中に数えない（AC-C14 と同じ長さ）
 * 今日の日付の勤務があり、退勤で終わっていれば退勤。打刻が無ければ、休暇、休日、未出勤の順に見る
 */
export function todayStateOf(input: TodayInput): TodayState {
  const now = Date.parse(input.now);
  const sorted = input.punches
    .filter((p) => Date.parse(p.punchedAt) <= now)
    .toSorted((a, b) => a.punchedAt.localeCompare(b.punchedAt));
  const last = sorted.at(-1);
  const clockIn = sorted.findLast((p) => p.kind === PunchKind.clockIn);
  const open =
    last !== undefined &&
    last.kind !== PunchKind.clockOut &&
    clockIn !== undefined &&
    now - Date.parse(clockIn.punchedAt) < missingClockOutAfterMinutes * 60_000;
  if (open) {
    return last.kind === PunchKind.breakStart
      ? TodayState.onBreak
      : TodayState.working;
  }
  const today = toBusinessDate(input.now);
  if (clockIn && toBusinessDate(clockIn.punchedAt) === today) {
    return TodayState.left;
  }
  if (input.hasLeave) return TodayState.onLeave;
  if (!input.isWorkday) return TodayState.dayOff;
  return TodayState.notYet;
}
