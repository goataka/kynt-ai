import { toBusinessDate, toBusinessTime } from "../domain/business-date";
import { PunchKind, type Punch } from "../domain/punch";
import { allowedNextKinds } from "../domain/punch-sequence";

export type PunchStatus = Readonly<{
  /** 今の状態を一言で。「勤務前」「勤務中（09:00から）」など */
  label: string;
  /** いちばん押すボタン。大きな主のボタンにする */
  primary: PunchKind;
  /** ほかに押せるボタン。押せないボタンは出さない */
  others: readonly PunchKind[];
  /** 前の日の出勤から続いている時の、その出勤の日 */
  continuedFrom?: string;
}>;

/** 「2026-12-17」を「12月17日（木）」にする */
export function dayLabel(date: string) {
  const [, month, day] = date.split("-").map(Number);
  const weekday = "日月火水木金土"[new Date(`${date}T00:00:00Z`).getUTCDay()];
  return `${month}月${day}日（${weekday}）`;
}

function timeOf(punch: Punch, today: string) {
  const date = toBusinessDate(punch.punchedAt);
  const time = toBusinessTime(punch.punchedAt);
  return date === today ? time : `${dayLabel(date)} ${time}`;
}

/**
 * 打刻の画面に出す、今の状態と押すボタン
 * 利用者：P-04 従業員、P-05 シフト・短時間（U-13、U-16）。開いてすぐ、今どの状態で、次に何を押すかが分かる
 * 受け入れ基準 AC-K44
 */
export function punchStatusOf(
  punches: readonly Punch[],
  today: string,
  /** 場所の名前の欄に名前があるか。無い時は訪問の開始を出さない。訪問の無い人のボタンを増やさない（AC-A08） */
  hasPlace = false,
): PunchStatus {
  const allowed = allowedNextKinds(punches, today).filter(
    (kind) => hasPlace || kind !== PunchKind.visitStart,
  );
  const last = punches.at(-1);
  const lastClockIn = punches.findLast((p) => p.kind === PunchKind.clockIn);
  const continuedFrom =
    last !== undefined &&
    last.kind !== PunchKind.clockOut &&
    lastClockIn !== undefined &&
    toBusinessDate(lastClockIn.punchedAt) < today
      ? toBusinessDate(lastClockIn.punchedAt)
      : undefined;
  const pick = (primary: PunchKind, label: string): PunchStatus => ({
    label,
    primary,
    others: allowed.filter((kind) => kind !== primary),
    ...(continuedFrom === undefined ? {} : { continuedFrom }),
  });
  if (last?.kind === PunchKind.breakStart) {
    return pick(PunchKind.breakEnd, `休憩中（${timeOf(last, today)}から）`);
  }
  // 訪問の間と、訪問先の間の移動。要件 A-11、AC-A08
  if (last?.kind === PunchKind.visitStart) {
    return pick(
      PunchKind.visitEnd,
      `訪問中（${last.place ?? ""}、${timeOf(last, today)}から）`,
    );
  }
  // 次の訪問先を入れると訪問の開始を、入れていなければ退勤を大きく出す
  if (last?.kind === PunchKind.visitEnd) {
    return pick(
      hasPlace ? PunchKind.visitStart : PunchKind.clockOut,
      `移動中（${timeOf(last, today)}に訪問を終了）`,
    );
  }
  if (
    (last?.kind === PunchKind.clockIn || last?.kind === PunchKind.breakEnd) &&
    lastClockIn !== undefined
  ) {
    return pick(
      PunchKind.clockOut,
      `勤務中（${timeOf(lastClockIn, today)}から）`,
    );
  }
  const finishedToday =
    last?.kind === PunchKind.clockOut &&
    toBusinessDate(last.punchedAt) === today;
  return pick(
    PunchKind.clockIn,
    finishedToday ? `退勤済み（${toBusinessTime(last.punchedAt)}）` : "勤務前",
  );
}
