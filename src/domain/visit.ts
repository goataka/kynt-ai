import { PunchKind, type Punch } from "./punch";

const millisecondsPerMinute = 60_000;

/**
 * 1日の打刻から、訪問の件数と、訪問先の間の移動の時間を出す。punches は時刻の順
 * 移動の時間は、訪問の終了から次の訪問の開始までの時間。間の休憩は除く。出勤から最初の訪問と、最後の訪問から退勤までは入れない
 * 訪問先の間の移動は、移動を命じられ自由に使えない時間なら労働時間に当たる（平16.8.27 基発0827001号）。働いた時間には元から入っている
 * 要件 A-11、AC-C30、L-58
 */
export function visitSummaryOf(punches: readonly Punch[]) {
  let visitCount = 0;
  let travelMilliseconds = 0;
  let pending = 0;
  let betweenVisits = false;
  punches.forEach((punch, index) => {
    const previous = punches[index - 1];
    if (
      betweenVisits &&
      previous !== undefined &&
      previous.kind !== PunchKind.breakStart
    ) {
      pending +=
        new Date(punch.punchedAt).getTime() -
        new Date(previous.punchedAt).getTime();
    }
    if (punch.kind === PunchKind.visitStart) {
      visitCount += 1;
      travelMilliseconds += pending;
    }
    if (punch.kind === PunchKind.visitEnd) betweenVisits = true;
    if (
      punch.kind !== PunchKind.visitEnd &&
      punch.kind !== PunchKind.breakStart &&
      punch.kind !== PunchKind.breakEnd
    ) {
      betweenVisits = false;
      pending = 0;
    }
  });
  return {
    visitCount,
    visitTravelMinutes: Math.floor(travelMilliseconds / millisecondsPerMinute),
  };
}
