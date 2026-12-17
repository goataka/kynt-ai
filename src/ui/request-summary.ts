import { toBusinessDate, toBusinessTime } from "../domain/business-date";
import { leaveUnitLabels, type LeaveType } from "../domain/leave";
import { punchKindLabels } from "../domain/punch";
import { requestKindLabels, type AttendanceRequest } from "../domain/request";
import { formatMinutes } from "./format";

/**
 * 申請の中身を1行で表す。対象の日、種類、休暇の種類と単位、直す打刻の時刻、予定の時間、入れ替える日、代休の元の日
 * 利用者：承認する上長と、申請した本人。種類と日付だけでは、同じ種類の申請を見分けられず、判断の材料が足りない
 * 出どころ：外部の利用者 Muse のフィードバック（2026-12-16、承認の画面で申請の中身と理由が見えない）
 */
export function requestSummary(
  request: AttendanceRequest,
  leaveTypes: readonly LeaveType[],
  allRequests: readonly AttendanceRequest[],
) {
  const parts = [request.targetDate, requestKindLabels[request.kind]];
  if (request.leave) {
    const name =
      leaveTypes.find(({ id }) => id === request.leave?.typeId)?.name ??
      request.leave.typeId;
    parts.push(`（${name}、${leaveUnitLabels[request.leave.unit]}）`);
  }
  const corrected = request.correctedPunch;
  if (corrected) {
    parts.push(
      `${punchKindLabels[corrected.kind]} ${toBusinessTime(corrected.punchedAt)}`,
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
