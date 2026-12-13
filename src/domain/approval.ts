import type { Employee, EmployeeId } from "./employee";
import type { AttendanceRequest } from "./request";

/**
 * 承認できるのは、申請した人の直属の上長と、その上長の代理承認者
 * 暫定：承認は1段階。要件 D-04
 */
export function approverIdsFor(
  applicantId: EmployeeId,
  employees: readonly Employee[],
): readonly EmployeeId[] {
  const applicant = employees.find(({ id }) => id === applicantId);
  const manager = employees.find(({ id }) => id === applicant?.managerId);
  if (!manager) return [];
  return manager.delegateId === undefined
    ? [manager.id]
    : [manager.id, manager.delegateId];
}

export function canDecide(
  request: AttendanceRequest,
  deciderId: EmployeeId,
  employees: readonly Employee[],
) {
  return (
    request.applicantId !== deciderId &&
    approverIdsFor(request.applicantId, employees).includes(deciderId)
  );
}
