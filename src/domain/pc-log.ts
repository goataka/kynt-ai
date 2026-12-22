import { PunchKind, type Punch } from "./punch";

/*
 * パソコンのログオンとログオフとの照合。要件 A-08、受け入れ基準 AC-A09 から AC-A11、対応表の L-32
 * 労働時間の適正な把握のための使用者が講ずべき措置に関するガイドライン（平成29年1月20日）の4(3)：
 * 自己申告と、入退場の記録やパソコンの使用時間の記録などとの間に著しい乖離がある時は、実態を調べて補正する
 * 打刻を客観的な記録とする会社でも、打刻とパソコンの使用時間の差は、働いた時間の漏れの手がかりになる
 */

/** パソコンの使用時間の記録。人と日ごとに1件。会社のパソコンの管理の仕組みから書き出したCSVを読み込む */
export type PcLog = Readonly<{
  /** 番号と日付をつないだもの。同じ人と日は読み込み直しで置き換える */
  id: string;
  employeeId: string;
  /** その日。YYYY-MM-DD */
  date: string;
  /** 最初のログオン。ISO の時刻 */
  logonAt: string;
  /** 最後のログオフ。無い時はその日の記録にログオフが無い */
  logoffAt?: string | undefined;
}>;

/** 打刻とパソコンの記録がこの分以上違えば、差の印を付ける。申請との乖離（AC-C15）と同じ30分にする */
export const pcGapMinutes = 30;

/** 差がある日の、勤務表の印 */
export const pcGapLabel = "パソコンとの差";

export const pcLogIdOf = (employeeId: string, date: string) =>
  `${employeeId}-${date}`;

const minutesBetween = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / 60_000);

export type PcGap = Readonly<{
  /** ログオンより出勤が遅い分。差が無い時は0 */
  lateClockInMinutes: number;
  /** ログオフより退勤が早い分。差が無い時は0 */
  earlyClockOutMinutes: number;
  /** その日に打刻が無いのに、パソコンを使っていた */
  noPunch: boolean;
}>;

/**
 * その日の打刻とパソコンの記録の差。差が30分に満たない時は undefined
 * 打刻の前にパソコンを使い始めた分と、打刻の後にパソコンを使い終えた分だけを見る。打刻の内側で使っていない時間は見ない
 */
export function pcGapOf(
  log: PcLog,
  punches: readonly Punch[],
): PcGap | undefined {
  const clockIn = punches.find((p) => p.kind === PunchKind.clockIn);
  const clockOut = punches.findLast((p) => p.kind === PunchKind.clockOut);
  if (!clockIn) {
    return { lateClockInMinutes: 0, earlyClockOutMinutes: 0, noPunch: true };
  }
  const late = Math.max(0, minutesBetween(log.logonAt, clockIn.punchedAt));
  const early =
    clockOut && log.logoffAt !== undefined
      ? Math.max(0, minutesBetween(clockOut.punchedAt, log.logoffAt))
      : 0;
  if (late < pcGapMinutes && early < pcGapMinutes) return undefined;
  return {
    lateClockInMinutes: late >= pcGapMinutes ? late : 0,
    earlyClockOutMinutes: early >= pcGapMinutes ? early : 0,
    noPunch: false,
  };
}

/** 差の説明。勤務表の印の横や、一覧に出す */
export function pcGapText(gap: PcGap) {
  if (gap.noPunch) return "打刻が無い日にパソコンを使っています";
  return [
    gap.lateClockInMinutes > 0
      ? `ログオンより出勤が${gap.lateClockInMinutes}分遅い`
      : undefined,
    gap.earlyClockOutMinutes > 0
      ? `ログオフより退勤が${gap.earlyClockOutMinutes}分早い`
      : undefined,
  ]
    .filter((part) => part !== undefined)
    .join("、");
}
