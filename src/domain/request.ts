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
/**
 * 残業と休日出勤の申請が、働く前の申請（事前）か、働いた後の申請（事後）か。要件 D-12、AC-D25
 * 上長と人事・労務が、前もって頼んだ残業か、後から申し出た残業かを見分ける
 */
export const RequestTiming = {
  before: "before",
  after: "after",
} as const;
export type RequestTiming = (typeof RequestTiming)[keyof typeof RequestTiming];

export const requestTimingLabels: Readonly<Record<RequestTiming, string>> = {
  before: "事前",
  after: "事後",
};

/** 事前と事後を見分ける申請の種類 */
export const timedRequestKinds: readonly RequestKind[] = [
  RequestKind.overtime,
  RequestKind.holidayWork,
];

/**
 * 申請の事前と事後。申請の時に決めた値を使う。前の版の申請には無いので、申請の日と対象の日で決め、同じ日なら分からないとする
 * 申請の日は業務の日付（日本時間）で渡す
 */
export function requestTimingOf(
  request: Pick<AttendanceRequest, "kind" | "targetDate" | "timing">,
  requestedDate: string,
): RequestTiming | undefined {
  if (!timedRequestKinds.includes(request.kind)) return undefined;
  if (request.timing !== undefined) return request.timing;
  if (requestedDate < request.targetDate) return RequestTiming.before;
  if (requestedDate > request.targetDate) return RequestTiming.after;
  return undefined;
}

export type LeaveDesignation = Readonly<{
  /** 指定した人事・労務の人 */
  designatedById: EmployeeId;
  /** 本人の意見を聞いた日。YYYY-MM-DD */
  heardOn: string;
  /** 聞いた本人の意見 */
  opinion: string;
}>;

/**
 * 年次有給休暇の計画的付与。労使協定で決めた日に、会社が年休を取らせる。労働基準法第39条第6項
 * 要件 E-15、受け入れ基準 AC-E40
 */
export type LeavePlan = Readonly<{
  /** 入れた人事・労務の人 */
  plannedById: EmployeeId;
  /** 労使協定の名前や締結日など、元になった協定が分かる言葉 */
  agreement: string;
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
  /**
   * 休憩の始まりを直す申請と一緒に足す、休憩の終わりの打刻。始まりと終わりを1つの申請で直し、承認も1回で済ませる
   * 休憩の始まり（correctedPunch の種類が休憩開始）の申請にだけ付く。前の版の申請には無い。PURE P-4、AC-D33
   */
  breakEndPunch?: CorrectedPunch | undefined;
  /** 休暇の申請の種類と単位。休暇でない申請には無い */
  leave?: LeaveDetail | undefined;
  /** 残業と休日出勤の申請の、予定の時間（分）。前の版の申請には無い */
  plannedMinutes?: number | undefined;
  /** 振替で、休みにする出勤日。YYYY-MM-DD。targetDate は出勤日にする元の休日。要件 D-09 */
  swapDate?: string | undefined;
  /** 代休の元になる、承認された休日出勤の申請。targetDate は代休の日。要件 D-09 */
  sourceRequestId?: string | undefined;
  /** 残業と休日出勤の申請の、事前か事後か。申請の時に決める。前の版の申請には無い。要件 D-12、AC-D25 */
  timing?: RequestTiming | undefined;
  /** 本人に代わって申請した人（承認者か人事・労務）。本人の申請には無い。要件 D-11、AC-D26 */
  proxyId?: EmployeeId | undefined;
  /** 差し戻された申請の「直して出し直す」から出した時の、元の申請。日や種類を直しても、出し直したと分かるようにする（AC-D38） */
  resubmitsId?: string | undefined;
  /** 使用者の時季指定でできた休暇。本人の申請には無い。要件 E-12 */
  designation?: LeaveDesignation | undefined;
  /** 計画的付与でできた休暇。本人の申請には無い。要件 E-15 */
  plan?: LeavePlan | undefined;
  /** 2段の承認で、1段目を承認した人と日時。2段目の承認を待つ間だけ意味がある。要件 D-07、AC-D29 */
  firstDeciderId?: EmployeeId | undefined;
  firstDecidedAt?: string | undefined;
  /** 代理承認者が承認した時の、代理した上長。上長本人や人事・労務の承認には無い。不具合 D-053、AC-D31 */
  deciderOnBehalfOf?: EmployeeId | undefined;
  status: RequestStatus;
  requestedAt: string;
  deciderId: EmployeeId | undefined;
  decidedAt: string | undefined;
  decisionComment: string;
}>;
