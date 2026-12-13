import { hasRetiredBy, type Employee, type EmployeeId } from "./employee";
import type { AttendanceRequest } from "./request";

/**
 * 承認できるのは、申請した人の直属の上長と、その上長の代理承認者
 * 退職日を過ぎた人（today が退職日の翌日以後の人）は承認者に数えない。上長が退職していても、代理承認者が退職していなければ代理承認者が承認する
 * 暫定：承認は1段階。要件 D-04、H-01、受け入れ基準 AC-D18
 * 暫定：上長の不在を切り替える設定は持たず、代理承認者はいつでも承認できる（AC-D02）
 */
export function approverIdsFor(
  applicantId: EmployeeId,
  employees: readonly Employee[],
  today: string,
): readonly EmployeeId[] {
  const applicant = employees.find(({ id }) => id === applicantId);
  const manager = employees.find(({ id }) => id === applicant?.managerId);
  if (!manager) return [];
  const delegate = employees.find(({ id }) => id === manager.delegateId);
  return [manager, delegate].flatMap((e) =>
    e !== undefined && !hasRetiredBy(e, today) ? [e.id] : [],
  );
}

export function canDecide(
  request: AttendanceRequest,
  deciderId: EmployeeId,
  employees: readonly Employee[],
  today: string,
) {
  return (
    request.applicantId !== deciderId &&
    approverIdsFor(request.applicantId, employees, today).includes(deciderId)
  );
}
