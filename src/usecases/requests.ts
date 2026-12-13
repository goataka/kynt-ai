import { canDecide } from "../domain/approval";
import type { EmployeeId } from "../domain/employee";
import {
  RequestKind,
  RequestStatus,
  type AttendanceRequest,
  type CorrectedPunch,
} from "../domain/request";
import { recordAudit } from "./audit";
import type { Dependencies } from "./dependencies";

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
}>;

function validateSubmit(input: SubmitInput) {
  if (input.kind !== RequestKind.punchCorrection) return;
  if (input.reason.trim() === "") {
    throw new RequestRuleError("打刻修正には理由が必要です。");
  }
  if (!input.correctedPunch) {
    throw new RequestRuleError(
      "打刻修正には、正しい打刻の種類と時刻が必要です。",
    );
  }
}

export function submitRequest(dependencies: Dependencies, input: SubmitInput) {
  validateSubmit(input);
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

export function decideRequest(dependencies: Dependencies, input: DecideInput) {
  const { repositories } = dependencies;
  const request = findPending(dependencies, input.requestId);
  if (!canDecide(request, input.deciderId, repositories.employees.list())) {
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
  repositories.requests.save({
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
  });
}
