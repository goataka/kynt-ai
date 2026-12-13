import { PunchKind, type Punch } from "./punch";

const nextKinds: Readonly<Record<PunchKind | "none", readonly PunchKind[]>> = {
  none: [PunchKind.clockIn],
  clockIn: [PunchKind.breakStart, PunchKind.clockOut],
  breakStart: [PunchKind.breakEnd],
  breakEnd: [PunchKind.breakStart, PunchKind.clockOut],
  clockOut: [PunchKind.clockIn],
};

/** 最後の打刻から、次に押せる打刻の種類を決める */
export function allowedNextKinds(punches: readonly Punch[]) {
  const last = punches.at(-1);
  return nextKinds[last?.kind ?? "none"];
}
