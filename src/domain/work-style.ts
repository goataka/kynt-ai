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
