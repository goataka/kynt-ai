import type { EmployeeId } from "./employee";

export const PunchKind = {
  clockIn: "clockIn",
  breakStart: "breakStart",
  breakEnd: "breakEnd",
  clockOut: "clockOut",
  /** 訪問先での仕事を始めた。要件 A-11、AC-A08 */
  visitStart: "visitStart",
  /** 訪問先での仕事を終えた。次の訪問の開始までは移動の時間 */
  visitEnd: "visitEnd",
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
  /** 場所の名前（店舗、現場、訪問先）。訪問の開始では必須。人の名前は書かない。要件 A-11、AC-A08 */
  place?: string | undefined;
  /**
   * 休憩の開始のうち、私用で仕事を抜けた中抜け。休憩と同じく労働時間に数えず、勤務表で分けて出す
   * テレワークのガイドラインの中抜け時間（S-53）。要件 A-12、受け入れ基準 AC-A12
   */
  away?: true | undefined;
}>;

export const punchKindLabels: Readonly<Record<PunchKind, string>> = {
  clockIn: "出勤",
  breakStart: "休憩の開始",
  breakEnd: "休憩の終了",
  clockOut: "退勤",
  visitStart: "訪問の開始",
  visitEnd: "訪問の終了",
};

/** 場所の名前の長さの上限 */
export const placeMaxLength = 40;

export const workLocationLabels: Readonly<Record<WorkLocation, string>> = {
  office: "出社",
  remote: "テレワーク",
  direct: "直行直帰",
};
