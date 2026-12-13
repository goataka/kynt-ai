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
  /** 打刻した時刻。ISO 8601。実証版ではブラウザの時計による */
  punchedAt: string;
}>;
