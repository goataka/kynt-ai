import type { EmployeeId } from "./employee";

export const PunchKind = {
  clockIn: "clockIn",
  breakStart: "breakStart",
  breakEnd: "breakEnd",
  clockOut: "clockOut",
} as const;

export type PunchKind = (typeof PunchKind)[keyof typeof PunchKind];

export const WorkLocation = {
  office: "office",
  remote: "remote",
  direct: "direct",
} as const;

export type WorkLocation = (typeof WorkLocation)[keyof typeof WorkLocation];

/** 打刻の元データ。追記のみで、修正は別の記録にする */
export type Punch = Readonly<{
  id: string;
  employeeId: EmployeeId;
  kind: PunchKind;
  location: WorkLocation;
  /** 打刻した時刻。ISO 8601。実証版の制約：ブラウザの時計による */
  punchedAt: string;
}>;

export const punchKindLabels: Readonly<Record<PunchKind, string>> = {
  clockIn: "出勤",
  breakStart: "休憩の開始",
  breakEnd: "休憩の終了",
  clockOut: "退勤",
};

export const workLocationLabels: Readonly<Record<WorkLocation, string>> = {
  office: "出社",
  remote: "テレワーク",
  direct: "直行直帰",
};
