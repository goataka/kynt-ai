export const WorkStyleKind = {
  fixed: "fixed",
  shift: "shift",
  flex: "flex",
  discretionary: "discretionary",
  manager: "manager",
} as const;

export type WorkStyleKind = (typeof WorkStyleKind)[keyof typeof WorkStyleKind];

export const workStyleKindLabels: Readonly<Record<WorkStyleKind, string>> = {
  fixed: "固定時間",
  shift: "シフト",
  flex: "フレックス",
  discretionary: "裁量労働",
  manager: "管理監督者",
};

export type WorkStyle = Readonly<{
  id: string;
  name: string;
  kind: WorkStyleKind;
  /** 1日の所定労働時間の分。短時間勤務は固定時間でこれを短くする */
  scheduledMinutes: number;
  /** 裁量労働のみなし時間の分。ほかの勤務形態では使わない */
  deemedMinutes: number;
  /** 固定時間の始業と終業（HH:mm）と休憩の分。要件 B-01。計算には使わず、所定と合うかを確かめる */
  startTime?: string | undefined;
  endTime?: string | undefined;
  breakMinutes?: number | undefined;
}>;

const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
const minutesOf = (time: string) => {
  const [hours = 0, minutes = 0] = time.split(":").map(Number);
  return hours * 60 + minutes;
};

/** 1日の法定労働時間。労働基準法第32条第2項 */
export const legalDailyMinutes = 8 * 60;

/** 休憩の下限。6時間を超えると45分、8時間を超えると60分。労働基準法第34条（L-02） */
export function minimumBreakMinutesFor(workMinutes: number) {
  if (workMinutes > 8 * 60) return 60;
  if (workMinutes > 6 * 60) return 45;
  return 0;
}

/**
 * 勤務形態を登録する前に確かめる。要件 B-01 から B-06
 * 所定労働時間は1日8時間まで（第32条、L-01）。変形労働時間制は年末の範囲の外
 * 裁量労働のみなし時間は24時間まで。8時間を超える分は時間外として数える
 */
export function workStyleProblemsOf(style: WorkStyle): string[] {
  const problems: string[] = [];
  if (style.name.trim() === "") problems.push("名前を入れてください。");
  if (
    !Number.isInteger(style.scheduledMinutes) ||
    style.scheduledMinutes <= 0 ||
    style.scheduledMinutes > legalDailyMinutes
  ) {
    problems.push(
      "1日の所定労働時間は1分から8時間までにしてください（労働基準法第32条）。",
    );
  }
  if (
    style.kind === "discretionary" &&
    (!Number.isInteger(style.deemedMinutes) ||
      style.deemedMinutes <= 0 ||
      style.deemedMinutes > 24 * 60)
  ) {
    problems.push("裁量労働のみなし時間は1分から24時間までにしてください。");
  }
  const { startTime, endTime, breakMinutes = 0 } = style;
  if (startTime === undefined && endTime === undefined) return problems;
  if (
    startTime === undefined ||
    endTime === undefined ||
    !timePattern.test(startTime) ||
    !timePattern.test(endTime)
  ) {
    problems.push("始業と終業は両方を時:分で入れてください。");
    return problems;
  }
  const span = minutesOf(endTime) - minutesOf(startTime);
  const work = span - breakMinutes;
  if (span <= 0) problems.push("終業は始業より後にしてください。");
  if (!Number.isInteger(breakMinutes) || breakMinutes < 0) {
    problems.push("休憩は0分以上にしてください。");
  } else if (span > 0 && work !== style.scheduledMinutes) {
    problems.push(
      `始業から終業までから休憩を引いた${work}分が、所定労働時間の${style.scheduledMinutes}分と合いません。`,
    );
  }
  if (span > 0 && breakMinutes < minimumBreakMinutesFor(work)) {
    problems.push(
      `${work}分働く日は、休憩を${minimumBreakMinutesFor(work)}分以上にしてください（労働基準法第34条）。`,
    );
  }
  return problems;
}

/**
 * 空で始めた時に入れておく勤務形態。要件 B-01 から B-06
 * 暫定：多くの中小企業で使う形を1つずつ。所定は1日8時間、短時間は6時間、裁量労働のみなしは8時間
 */
export const defaultWorkStyles: readonly WorkStyle[] = [
  {
    id: "W01",
    name: "固定時間",
    kind: "fixed",
    scheduledMinutes: 480,
    deemedMinutes: 0,
  },
  {
    id: "W02",
    name: "短時間",
    kind: "fixed",
    scheduledMinutes: 360,
    deemedMinutes: 0,
  },
  {
    id: "W03",
    name: "フレックス",
    kind: "flex",
    scheduledMinutes: 480,
    deemedMinutes: 0,
  },
  {
    id: "W04",
    name: "裁量労働",
    kind: "discretionary",
    scheduledMinutes: 480,
    deemedMinutes: 480,
  },
  {
    id: "W05",
    name: "管理監督者",
    kind: "manager",
    scheduledMinutes: 480,
    deemedMinutes: 0,
  },
  {
    id: "W06",
    name: "シフト",
    kind: "shift",
    scheduledMinutes: 480,
    deemedMinutes: 0,
  },
];
