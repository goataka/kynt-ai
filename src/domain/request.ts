import type { EmployeeId } from "./employee";
import type { LeaveDetail } from "./leave";
import type { Punch } from "./punch";

export const RequestKind = {
  overtime: "overtime",
  holidayWork: "holidayWork",
  punchCorrection: "punchCorrection",
  leave: "leave",
  remote: "remote",
  direct: "direct",
  holidaySwap: "holidaySwap",
  compensatoryLeave: "compensatoryLeave",
} as const;

export type RequestKind = (typeof RequestKind)[keyof typeof RequestKind];

export const requestKindLabels: Readonly<Record<RequestKind, string>> = {
  overtime: "残業",
  holidayWork: "休日出勤",
  punchCorrection: "打刻修正",
  leave: "休暇",
  remote: "テレワーク",
  direct: "直行直帰",
  holidaySwap: "振替休日",
  compensatoryLeave: "代休",
};

export const RequestStatus = {
  pending: "pending",
  approved: "approved",
  returned: "returned",
  withdrawn: "withdrawn",
} as const;

export type RequestStatus = (typeof RequestStatus)[keyof typeof RequestStatus];

export const requestStatusLabels: Readonly<Record<RequestStatus, string>> = {
  pending: "承認待ち",
  approved: "承認済み",
  returned: "差し戻し",
  withdrawn: "取り消し",
};

/**
 * 使用者の時季指定。年5日に足りない日を、本人の意見を聞いて使用者が決める。要件 E-12
 * 労働基準法第39条第7項、施行規則第24条の6
 */
export type LeaveDesignation = Readonly<{
  /** 指定した人事・労務の人 */
  designatedById: EmployeeId;
  /** 本人の意見を聞いた日。YYYY-MM-DD */
  heardOn: string;
  /** 聞いた本人の意見 */
  opinion: string;
}>;

/** 打刻修正で足す打刻。元の打刻は消さず、承認された修正を重ねて使う */
export type CorrectedPunch = Pick<Punch, "kind" | "location" | "punchedAt"> &
  Readonly<{ replacesPunchId: string | undefined }>;

export type AttendanceRequest = Readonly<{
  id: string;
  applicantId: EmployeeId;
  kind: RequestKind;
  /** 対象の日。YYYY-MM-DD */
  targetDate: string;
  reason: string;
  correctedPunch: CorrectedPunch | undefined;
  /** 休暇の申請の種類と単位。休暇でない申請には無い */
  leave?: LeaveDetail | undefined;
  /** 残業と休日出勤の申請の、予定の時間（分）。前の版の申請には無い */
  plannedMinutes?: number | undefined;
  /** 振替で、休みにする出勤日。YYYY-MM-DD。targetDate は出勤日にする元の休日。要件 D-09 */
  swapDate?: string | undefined;
  /** 代休の元になる、承認された休日出勤の申請。targetDate は代休の日。要件 D-09 */
  sourceRequestId?: string | undefined;
  /** 使用者の時季指定でできた休暇。本人の申請には無い。要件 E-12 */
  designation?: LeaveDesignation | undefined;
  status: RequestStatus;
  requestedAt: string;
  deciderId: EmployeeId | undefined;
  decidedAt: string | undefined;
  decisionComment: string;
}>;
