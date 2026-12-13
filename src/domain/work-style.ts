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
}>;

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
