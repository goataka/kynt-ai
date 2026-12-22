import { toBusinessDate } from "../domain/business-date";
import type { Employee, EmployeeId } from "../domain/employee";
import {
  healthInterviewIdOf,
  type HealthInterviewRequest,
} from "../domain/health-interview";
import {
  addMonthsTo,
  healthCheckThresholdMinutes,
} from "../domain/overtime-agreement";
import { actorOf } from "./actor";
import { recordAudit } from "./audit";
import type { Dependencies } from "./dependencies";
import { currentMonthOf } from "./monthly-close";
import { overtimeReportOf } from "./overtime";

/**
 * 医師の面接指導の申出と受付。要件 F-13、受け入れ基準 AC-F30 から AC-F32
 * 労働安全衛生法第66条の8、労働安全衛生規則第52条の3。法令と機能の対応表の L-42
 * 申出と受付の日だけを残す。面接の結果や心身の状態の情報は持たない
 */

export class HealthInterviewRuleError extends Error {}

const isHr = (employee: Employee) => employee.roles.includes("hr");

const requestOf = (
  dependencies: Dependencies,
  employeeId: EmployeeId,
  month: string,
) =>
  dependencies.repositories.healthInterviewRequests
    .list()
    .find(({ id }) => id === healthInterviewIdOf(employeeId, month));

/** 申し出られる月。今の月と前の月のうち、週40時間を超えた時間が80時間を超え、まだ申し出ていない月 */
export function requestableMonthsOf(
  dependencies: Dependencies,
  employee: Employee,
): string[] {
  const current = currentMonthOf(dependencies);
  return [addMonthsTo(current, -1), current].filter(
    (month) =>
      overtimeReportOf(dependencies, employee, month).healthExcessMinutes >
        healthCheckThresholdMinutes &&
      requestOf(dependencies, employee.id, month) === undefined,
  );
}

/** 本人が申し出る。80時間を超えた月の分だけ。AC-F30 */
export function requestHealthInterview(
  dependencies: Dependencies,
  given: Employee,
  month: string,
) {
  const actor = actorOf(dependencies, given.id, "医師の面接指導を申出");
  if (requestOf(dependencies, actor.id, month)) {
    throw new HealthInterviewRuleError(
      `${month}分の医師の面接指導は、もう申し出ています。`,
    );
  }
  if (!requestableMonthsOf(dependencies, actor).includes(month)) {
    throw new HealthInterviewRuleError(
      `${month}分は、週40時間を超えて働いた時間が80時間を超えていないため、この画面からは申し出られません。疲労が気になる時は、人事・労務か産業医に相談してください。`,
    );
  }
  const request: HealthInterviewRequest = {
    id: healthInterviewIdOf(actor.id, month),
    employeeId: actor.id,
    month,
    requestedOn: toBusinessDate(dependencies.now()),
  };
  dependencies.repositories.healthInterviewRequests.save(request);
  recordAudit(dependencies, {
    actorId: actor.id,
    action: "healthInterview.request",
    targetId: request.id,
    detail: `${month}分`,
  });
}

/** 人事・労務が受け付ける。受け付けた日を残す。AC-F31 */
export function acceptHealthInterview(
  dependencies: Dependencies,
  given: Employee,
  requestId: string,
) {
  const actor = actorOf(dependencies, given.id, "面接指導の申出を受付");
  if (!isHr(actor)) {
    throw new HealthInterviewRuleError(
      "医師の面接指導の申出を受け付けられるのは、人事・労務です。",
    );
  }
  const { healthInterviewRequests } = dependencies.repositories;
  const request = healthInterviewRequests
    .list()
    .find(({ id }) => id === requestId);
  if (!request) {
    throw new HealthInterviewRuleError("申出が見つかりません。");
  }
  if (request.acceptedOn !== undefined) {
    throw new HealthInterviewRuleError(
      `この申出は、${request.acceptedOn}に受け付けています。`,
    );
  }
  const acceptedOn = toBusinessDate(dependencies.now());
  healthInterviewRequests.save({
    ...request,
    acceptedOn,
    acceptedById: actor.id,
  });
  recordAudit(dependencies, {
    actorId: actor.id,
    action: "healthInterview.accept",
    targetId: request.id,
    detail: `${request.month}分`,
  });
}

/** 見られる申出。本人は自分の分、人事・労務は全員の分。上長と経営者には出さない。AC-F32 */
export function healthInterviewRequestsFor(
  dependencies: Dependencies,
  viewer: Employee,
): HealthInterviewRequest[] {
  return dependencies.repositories.healthInterviewRequests
    .list()
    .filter((r) => isHr(viewer) || r.employeeId === viewer.id)
    .toSorted(
      (a, b) =>
        b.requestedOn.localeCompare(a.requestedOn) ||
        a.employeeId.localeCompare(b.employeeId),
    );
}
