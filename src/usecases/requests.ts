import { canDecide } from "../domain/approval";
import { toBusinessDate } from "../domain/business-date";
import type { EmployeeId } from "../domain/employee";
import { punchKindLabels } from "../domain/punch";
import {
  RequestKind,
  requestKindLabels,
  RequestStatus,
  requestStatusLabels,
  type AttendanceRequest,
  type CorrectedPunch,
} from "../domain/request";
import {
  annualLeaveBalance,
  annualLeaveTypeId,
  type LeaveDetail,
} from "../domain/leave";
import { actorOf } from "./actor";
import { recordAudit } from "./audit";
import { annualLeaveGrantsOf, takenLeaveOf, takenLeavesOf } from "./leave";
import type { Dependencies } from "./dependencies";
import { assertNotRetired } from "./employment";
import { assertNotClosed } from "./monthly-close";

export class RequestRuleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RequestRuleError";
  }
}

export type SubmitInput = Readonly<{
  applicantId: EmployeeId;
  kind: RequestKind;
  targetDate: string;
  reason: string;
  correctedPunch: CorrectedPunch | undefined;
  leave?: LeaveDetail | undefined;
  plannedMinutes?: number | undefined;
}>;

function validateLeave(dependencies: Dependencies, input: SubmitInput) {
  const leave = input.leave;
  const { leaveTypes } = dependencies.repositories.settings.get();
  if (!leave || !leaveTypes.some(({ id }) => id === leave.typeId)) {
    throw new RequestRuleError("休暇の種類を選んでください。");
  }
  if (leave.typeId !== annualLeaveTypeId) return;
  const employee = dependencies.repositories.employees
    .list()
    .find(({ id }) => id === input.applicantId);
  if (!employee) throw new RequestRuleError("申請する人が見つかりません。");
  const pending = dependencies.repositories.requests
    .list()
    .filter(
      (r) =>
        r.applicantId === input.applicantId &&
        r.status === RequestStatus.pending,
    )
    .flatMap(takenLeaveOf);
  const requested = { date: input.targetDate, ...leave };
  const { shortage } = annualLeaveBalance(
    annualLeaveGrantsOf(dependencies, employee, input.targetDate),
    [...takenLeavesOf(dependencies, employee.id), ...pending, requested],
    input.targetDate,
  );
  if (shortage > 0) {
    throw new RequestRuleError(
      "その日に使える年次有給休暇が足りません。承認待ちの休暇も数えています。",
    );
  }
}

function validateSubmit(dependencies: Dependencies, input: SubmitInput) {
  if (input.kind === RequestKind.leave) {
    validateLeave(dependencies, input);
    return;
  }
  if (
    input.kind === RequestKind.overtime ||
    input.kind === RequestKind.holidayWork
  ) {
    const planned = input.plannedMinutes;
    if (planned === undefined || !Number.isInteger(planned) || planned <= 0) {
      throw new RequestRuleError("予定の時間を1分以上で入れてください。");
    }
    return;
  }
  if (input.kind !== RequestKind.punchCorrection) return;
  if (input.reason.trim() === "") {
    throw new RequestRuleError("打刻修正には理由が必要です。");
  }
  if (!input.correctedPunch) {
    throw new RequestRuleError(
      "打刻修正には、正しい打刻の種類と時刻が必要です。",
    );
  }
  validateCorrectedPunch(dependencies, input, input.correctedPunch);
}

/**
 * 打刻修正の時刻と、置き換える打刻が、対象の日のものか。まだ来ていない時刻に直していないか
 * 対象の日だけで締めを確かめるため、ほかの日の打刻を直せないようにする。要件 D-02、G-02、受け入れ基準 AC-D17
 * 先の時刻の打刻は、働いた記録にならず、今日の打刻を止める。要件 A-02、受け入れ基準 AC-D16
 */
function validateCorrectedPunch(
  dependencies: Dependencies,
  input: SubmitInput,
  corrected: CorrectedPunch,
) {
  const punchedAt = new Date(corrected.punchedAt);
  if (Number.isNaN(punchedAt.getTime())) {
    throw new RequestRuleError("打刻修正の時刻が正しくありません。");
  }
  const punchedOn = toBusinessDate(punchedAt);
  if (punchedOn !== input.targetDate) {
    throw new RequestRuleError(
      `直す時刻の日（${punchedOn}）が、対象の日（${input.targetDate}）と違います。日をまたぐ勤務の退勤は、その時刻の日を対象の日にしてください。`,
    );
  }
  assertNotFuture(dependencies, corrected);
  const replacesId = corrected.replacesPunchId;
  if (replacesId === undefined) return;
  const replaced = dependencies.repositories.punches
    .listByEmployee(input.applicantId)
    .find(({ id }) => id === replacesId);
  if (!replaced) {
    throw new RequestRuleError("置き換える打刻が見つかりません。");
  }
  const replacedOn = toBusinessDate(replaced.punchedAt);
  if (replacedOn !== input.targetDate) {
    throw new RequestRuleError(
      `置き換える打刻の日（${replacedOn}）が、対象の日（${input.targetDate}）と違います。`,
    );
  }
}

/** まだ来ていない時刻への打刻修正を断る。受け入れ基準 AC-D16 */
function assertNotFuture(
  dependencies: Dependencies,
  corrected: CorrectedPunch,
) {
  if (new Date(corrected.punchedAt) > dependencies.now()) {
    throw new RequestRuleError(
      "まだ来ていない時刻には、打刻を直せません。その時刻が過ぎてから申請してください。",
    );
  }
}

/** 監査ログに残す、申請の中身 */
function describeRequest(request: AttendanceRequest) {
  const parts = [requestKindLabels[request.kind], request.targetDate];
  if (request.correctedPunch) {
    parts.push(
      punchKindLabels[request.correctedPunch.kind],
      request.correctedPunch.punchedAt,
    );
  }
  if (request.plannedMinutes !== undefined) {
    parts.push(`予定${request.plannedMinutes}分`);
  }
  if (request.leave) parts.push(request.leave.typeId, request.leave.unit);
  return parts.join(" ");
}

/** 退職日より後の日は、働く日でも休む日でもないので申請できない */
function assertBeforeRetirement(
  dependencies: Dependencies,
  input: SubmitInput,
) {
  const retireDate = dependencies.repositories.employees
    .list()
    .find(({ id }) => id === input.applicantId)?.retireDate;
  if (retireDate !== undefined && input.targetDate > retireDate) {
    throw new RequestRuleError(
      `退職日（${retireDate}）より後の日は申請できません。`,
    );
  }
}

export function submitRequest(dependencies: Dependencies, input: SubmitInput) {
  assertNotRetired(dependencies, input.applicantId, "申請");
  assertBeforeRetirement(dependencies, input);
  validateSubmit(dependencies, input);
  assertNotClosed(dependencies, input.applicantId, input.targetDate);
  const request: AttendanceRequest = {
    ...input,
    id: dependencies.createId(),
    status: RequestStatus.pending,
    requestedAt: dependencies.now().toISOString(),
    deciderId: undefined,
    decidedAt: undefined,
    decisionComment: "",
  };
  dependencies.repositories.requests.save(request);
  recordAudit(dependencies, {
    actorId: input.applicantId,
    action: "request.submit",
    targetId: request.id,
    detail: `${input.kind} ${input.targetDate} ${input.reason}`,
    after: describeRequest(request),
    reason: input.reason,
  });
  return request;
}

function findPending(dependencies: Dependencies, requestId: string) {
  const request = dependencies.repositories.requests
    .list()
    .find(({ id }) => id === requestId);
  if (request?.status !== RequestStatus.pending) {
    throw new RequestRuleError("承認待ちの申請ではありません。");
  }
  return request;
}

export function withdrawRequest(
  dependencies: Dependencies,
  requestId: string,
  actorId: EmployeeId,
) {
  actorOf(dependencies, actorId, "申請を取り消し");
  const request = findPending(dependencies, requestId);
  if (request.applicantId !== actorId) {
    throw new RequestRuleError("取り消せるのは申請した本人だけです。");
  }
  dependencies.repositories.requests.save({
    ...request,
    status: RequestStatus.withdrawn,
  });
  recordAudit(dependencies, {
    actorId,
    action: "request.withdraw",
    targetId: requestId,
    detail: "",
    before: requestStatusLabels.pending,
    after: requestStatusLabels.withdrawn,
  });
}

export type Decision =
  typeof RequestStatus.approved | typeof RequestStatus.returned;

export type DecideInput = Readonly<{
  requestId: string;
  deciderId: EmployeeId;
  decision: Decision;
  comment: string;
}>;

/** 承認と差し戻しができるかを確かめ、対象の申請を返す。保存はしない */
function checkDecision(dependencies: Dependencies, input: DecideInput) {
  const { repositories } = dependencies;
  // 退職した上長や、見つからない人は承認も差し戻しもできない。要件 J-01、H-01
  actorOf(dependencies, input.deciderId, "承認や差し戻しを");
  const request = findPending(dependencies, input.requestId);
  const today = toBusinessDate(dependencies.now());
  if (
    !canDecide(request, input.deciderId, repositories.employees.list(), today)
  ) {
    throw new RequestRuleError(
      "この申請を承認できるのは、直属の上長か代理承認者です。",
    );
  }
  if (
    input.decision === RequestStatus.returned &&
    input.comment.trim() === ""
  ) {
    throw new RequestRuleError("差し戻す時は理由を書いてください。");
  }
  if (input.decision === RequestStatus.approved) {
    assertNotClosed(dependencies, request.applicantId, request.targetDate);
    if (request.correctedPunch) {
      assertNotFuture(dependencies, request.correctedPunch);
    }
  }
  return request;
}

/** 決めた結果を保存し、監査ログに残す */
function saveDecision(
  dependencies: Dependencies,
  request: AttendanceRequest,
  input: DecideInput,
) {
  dependencies.repositories.requests.save({
    ...request,
    status: input.decision,
    deciderId: input.deciderId,
    decidedAt: dependencies.now().toISOString(),
    decisionComment: input.comment,
  });
  recordAudit(dependencies, {
    actorId: input.deciderId,
    action: `request.${input.decision}`,
    targetId: request.id,
    detail: input.comment,
    before: `${describeRequest(request)} ${requestStatusLabels.pending}`,
    after: requestStatusLabels[input.decision],
    reason: input.comment,
  });
}

export function decideRequest(dependencies: Dependencies, input: DecideInput) {
  saveDecision(dependencies, checkDecision(dependencies, input), input);
}

/**
 * 選んだ申請をまとめて承認する。要件 D-10、受け入れ基準 AC-D13
 * 先にすべてを確かめ、1件でも承認できなければ、どれも承認しない。監査ログは1件ずつ残す
 * 差し戻しは理由が要るので、まとめてはできない（D-05）
 */
export function approveRequests(
  dependencies: Dependencies,
  deciderId: string,
  requestIds: readonly string[],
) {
  const ids = [...new Set(requestIds)];
  if (ids.length === 0) {
    throw new RequestRuleError("まとめて承認する申請を選んでください。");
  }
  const checked = ids.map((requestId) => {
    const input: DecideInput = {
      requestId,
      deciderId,
      decision: RequestStatus.approved,
      comment: "",
    };
    try {
      return { input, request: checkDecision(dependencies, input) };
    } catch (error) {
      const request = dependencies.repositories.requests
        .list()
        .find(({ id }) => id === requestId);
      const name = request ? describeRequest(request) : requestId;
      const message = error instanceof Error ? error.message : String(error);
      throw new RequestRuleError(
        `${name} の申請は承認できません。${message}まとめて承認はどれも行っていません。`,
      );
    }
  });
  checked.forEach(({ input, request }) =>
    saveDecision(dependencies, request, input),
  );
  return checked.length;
}
