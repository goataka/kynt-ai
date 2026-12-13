import { toBusinessDate } from "./business-date";
import { PunchKind, type Punch } from "./punch";

const nextKinds: Readonly<Record<PunchKind | "none", readonly PunchKind[]>> = {
  none: [PunchKind.clockIn],
  clockIn: [PunchKind.breakStart, PunchKind.clockOut],
  breakStart: [PunchKind.breakEnd],
  breakEnd: [PunchKind.breakStart, PunchKind.clockOut],
  clockOut: [PunchKind.clockIn],
};

/**
 * 最後の打刻から、次に押せる打刻の種類を決める
 * 最後の打刻が前の日なら、退勤を忘れた時のために出勤も押せるようにする
 */
export function allowedNextKinds(punches: readonly Punch[], today: string) {
  const last = punches.at(-1);
  const kinds = nextKinds[last?.kind ?? "none"];
  const isFromEarlierDay =
    last !== undefined && toBusinessDate(last.punchedAt) < today;
  return isFromEarlierDay && !kinds.includes(PunchKind.clockIn)
    ? [PunchKind.clockIn, ...kinds]
    : kinds;
}
