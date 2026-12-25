import { PunchKind, type Punch } from "./punch";
import { groupByWorkDate } from "./work-time";

/** 勤務日ごとの中抜けの時間 */
export type AwayDay = Readonly<{
  date: string;
  minutes: number;
  count: number;
}>;

/**
 * 中抜けの時間を勤務日ごとに数える。中抜けの開始（away の付いた休憩の開始）から、次の休憩の終了までの分
 * 終了の無い中抜けは数えない（打刻漏れとして勤務表に出る）。中抜けは休憩なので、労働時間の計算はこれまでどおり
 * テレワークのガイドラインの中抜け時間（S-53、対応表 L-65）。要件 A-12、受け入れ基準 AC-A12
 */
export function awayDaysOf(
  punches: readonly Punch[],
  keepUntil?: string,
): AwayDay[] {
  const days: AwayDay[] = [];
  for (const [date, list] of groupByWorkDate(punches, keepUntil)) {
    let minutes = 0;
    let count = 0;
    let startedAt: string | undefined;
    for (const punch of list) {
      if (punch.kind === PunchKind.breakStart) {
        startedAt = punch.away === true ? punch.punchedAt : undefined;
      } else if (punch.kind === PunchKind.breakEnd && startedAt !== undefined) {
        minutes += Math.round(
          (Date.parse(punch.punchedAt) - Date.parse(startedAt)) / 60000,
        );
        count += 1;
        startedAt = undefined;
      }
    }
    if (count > 0) days.push({ date, minutes, count });
  }
  return days;
}
