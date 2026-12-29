import {
  timeOnWorkDate,
  toBusinessDate,
  toBusinessTime,
} from "../domain/business-date";
import type { LeaveType } from "../domain/leave";
import { punchKindLabels } from "../domain/punch";
import {
  requestKindLabels,
  requestTimingLabels,
  requestTimingOf,
  type AttendanceRequest,
} from "../domain/request";
import { formatMinutes } from "./format";

/**
 * 申請の中身を1行で表す。対象の日、種類（残業と休日出勤は事前か事後か）、休暇の種類と単位、直す打刻の時刻、予定の時間、入れ替える日、代休の元の日
 * 利用者：承認する上長と、申請した本人。種類と日付だけでは、同じ種類の申請を見分けられず、判断の材料が足りない
 * 出どころ：外部の利用者 Muse のフィードバック（2026-12-16、承認の画面で申請の中身と理由が見えない）
 */
export function requestSummary(
  request: AttendanceRequest,
  leaveTypes: readonly LeaveType[],
  allRequests: readonly AttendanceRequest[],
  /** 休暇の単位の文。半休の名前は、その人のその日の勤務で替わる（leaveTextOn） */
  leaveTextOf: (
    request: AttendanceRequest,
    leave: NonNullable<AttendanceRequest["leave"]>,
  ) => string,
) {
  const timing = requestTimingOf(request, toBusinessDate(request.requestedAt));
  // 残業と休日出勤は、事前の申請か事後の申請かを添える。要件 D-12、AC-D25
  const parts = [
    request.targetDate,
    timing === undefined
      ? requestKindLabels[request.kind]
      : `${requestKindLabels[request.kind]}（${requestTimingLabels[timing]}）`,
  ];
  if (request.leave) {
    const name =
      leaveTypes.find(({ id }) => id === request.leave?.typeId)?.name ??
      request.leave.typeId;
    parts.push(`（${name}、${leaveTextOf(request, request.leave)}）`);
  }
  // 休憩の始まりと終わりを1つの申請で直す時は、両方を出す（AC-D33）
  for (const corrected of [request.correctedPunch, request.breakEndPunch]) {
    if (!corrected) continue;
    parts.push(
      `${punchKindLabels[corrected.kind]} ${timeOnWorkDate(corrected.punchedAt, request.targetDate)}`,
    );
  }
  if (request.plannedMinutes !== undefined) {
    parts.push(`予定 ${formatMinutes(request.plannedMinutes)}`);
  }
  if (request.swapDate) parts.push(`${request.swapDate}と入れ替え`);
  if (request.sourceRequestId) {
    const source = allRequests.find(({ id }) => id === request.sourceRequestId);
    if (source) parts.push(`${source.targetDate}の休日出勤の代わり`);
  }
  return parts.join(" ").replace(/ （/g, "（");
}

/** 申請の理由。無い時も「なし」と出し、書き忘れか見落としかを迷わせない */
export const reasonText = (request: AttendanceRequest) =>
  `理由：${request.reason.trim() === "" ? "なし" : request.reason}`;

/** 申請や判断の日時。業務の日付と時刻で出す */
export const dateTimeText = (instant: string) =>
  `${toBusinessDate(instant)} ${toBusinessTime(instant)}`;
