import {
  employeesOn,
  hasRetiredBy,
  type Employee,
  type EmployeeId,
} from "./employee";
import type { AttendanceRequest } from "./request";

/**
 * 申請した人の直属の上長と、その上長の代理承認者。知らせを受ける「承認者」もこの人たち
 * 退職日を過ぎた人（today が退職日の翌日以後の人）は承認者に数えない。上長が退職していても、代理承認者が退職していなければ代理承認者が承認する
 * 上長も代理承認者もいない人の申請を誰が承認するかは deciderIdsFor で決める
 * 承認は既定で1段階（業務要件の回答、0045）。会社が選んだ種類の申請だけ、2段目を secondApproverIdsFor で足す（D-07）。要件 D-04、H-01、受け入れ基準 AC-D18
 * 上長の不在を切り替える設定は持たず、代理承認者はいつでも承認できる（AC-D02）。不在の時に承認が止まらないことを優先し、誰が承認したかは監査ログで分かる
 * 上長に代理承認者の期間がある時は、その期間の日だけ代理承認者が承認する。期間が過ぎると自動で外れる（要件 D-14、AC-D28）
 */
export function approverIdsFor(
  applicantId: EmployeeId,
  given: readonly Employee[],
  today: string,
): readonly EmployeeId[] {
  // 異動の適用日からは、新しい上長が承認する（要件 H-06、AC-H21）
  const employees = employeesOn(given, today);
  const applicant = employees.find(({ id }) => id === applicantId);
  const manager = employees.find(({ id }) => id === applicant?.managerId);
  if (!manager) return [];
  const period = manager.delegatePeriod;
  const inPeriod =
    period === undefined ||
    (period.from <= today &&
      (period.until === undefined || today <= period.until));
  const delegate = inPeriod
    ? employees.find(({ id }) => id === manager.delegateId)
    : undefined;
  return [manager, delegate].flatMap((e) =>
    e !== undefined && !hasRetiredBy(e, today) ? [e.id] : [],
  );
}

/**
 * 承認した人が、上長の代理承認者として承認したなら、その上長。上長本人や、人事・労務として承認した時は undefined
 * 監査ログと申請で、代理の承認とふつうの承認を分けるため。不具合 D-053、受け入れ基準 AC-D31
 */
export function delegatedManagerIdOf(
  applicantId: EmployeeId,
  deciderId: EmployeeId,
  given: readonly Employee[],
  today: string,
): EmployeeId | undefined {
  const employees = employeesOn(given, today);
  const applicant = employees.find(({ id }) => id === applicantId);
  const manager = employees.find(({ id }) => id === applicant?.managerId);
  if (!manager || manager.id === deciderId) return undefined;
  return approverIdsFor(applicantId, given, today).includes(deciderId) &&
    manager.delegateId === deciderId
    ? manager.id
    : undefined;
}

/** 代理の承認を、監査ログの理由に添える文 */
export const onBehalfText = (
  managerId: EmployeeId | undefined,
  act = "承認",
) => (managerId === undefined ? "" : `上長 ${managerId} の代理として${act}`);

const isHrOrAdmin = (employee: Employee) =>
  employee.roles.includes("hr") || employee.roles.includes("admin");

/**
 * 申請と月の確定を承認できる人。ふだんは直属の上長と、その上長の代理承認者（approverIdsFor）
 * 上長も代理承認者もいない人（上長の無い人、上長と代理承認者が退職日を過ぎた人）は、人事・労務かシステム管理者が承認する。本人と、退職日を過ぎた人は除く
 * 製品企画の答え（2026-12-14）による。要件 D-04、G-01、受け入れ基準 AC-D18、AC-G01
 */
export function deciderIdsFor(
  applicantId: EmployeeId,
  employees: readonly Employee[],
  today: string,
): readonly EmployeeId[] {
  const approvers = approverIdsFor(applicantId, employees, today);
  if (approvers.length > 0) return approvers;
  return employees
    .filter(
      (e) => e.id !== applicantId && isHrOrAdmin(e) && !hasRetiredBy(e, today),
    )
    .map(({ id }) => id);
}

/**
 * 2段の承認の2段目を承認できる人。申請した人の上長の、そのまた上長と代理承認者（approverIdsFor を上長に使う）
 * 申請した人、代わりに申請した人、1段目を承認した人は除く。いない時は2段目を置かない。要件 D-07、AC-D29
 */
export function secondApproverIdsFor(
  request: AttendanceRequest,
  firstDeciderId: EmployeeId,
  employees: readonly Employee[],
  today: string,
): readonly EmployeeId[] {
  const applicant = employeesOn(employees, today).find(
    ({ id }) => id === request.applicantId,
  );
  if (applicant?.managerId === undefined) return [];
  return approverIdsFor(applicant.managerId, employees, today).filter(
    (id) =>
      id !== request.applicantId &&
      id !== request.proxyId &&
      id !== firstDeciderId,
  );
}

/**
 * その申請を承認できる人。代わりに申請した人（proxyId）は、自分で出した申請を承認できない（要件 D-11、AC-D26）
 * 上長が1人で、本人の知らないうちに部下の打刻や時間を変えられないようにする（労働時間の適正な把握のガイドライン 4(3)、対応表の L-32）
 * 代わりの人を除くと承認できる人がいない時は、本人と代わりの人のほかの、人事・労務かシステム管理者が承認する
 */
export function requestDeciderIdsFor(
  request: AttendanceRequest,
  employees: readonly Employee[],
  today: string,
): readonly EmployeeId[] {
  // 1段目の承認が済んだ申請は、2段目の人が承認する。2段目の人が退職などでいなくなった時は、人事・労務かシステム管理者が承認する
  if (request.firstDeciderId !== undefined) {
    const second = secondApproverIdsFor(
      request,
      request.firstDeciderId,
      employees,
      today,
    );
    if (second.length > 0) return second;
    return employees
      .filter(
        (e) =>
          e.id !== request.applicantId &&
          e.id !== request.proxyId &&
          e.id !== request.firstDeciderId &&
          isHrOrAdmin(e) &&
          !hasRetiredBy(e, today),
      )
      .map(({ id }) => id);
  }
  const deciders = deciderIdsFor(request.applicantId, employees, today).filter(
    (id) => id !== request.proxyId,
  );
  if (deciders.length > 0 || request.proxyId === undefined) return deciders;
  return employees
    .filter(
      (e) =>
        e.id !== request.applicantId &&
        e.id !== request.proxyId &&
        isHrOrAdmin(e) &&
        !hasRetiredBy(e, today),
    )
    .map(({ id }) => id);
}

export function canDecide(
  request: AttendanceRequest,
  deciderId: EmployeeId,
  employees: readonly Employee[],
  today: string,
) {
  return (
    request.applicantId !== deciderId &&
    requestDeciderIdsFor(request, employees, today).includes(deciderId)
  );
}
