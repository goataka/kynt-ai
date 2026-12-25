import type { Employee, EmployeeId } from "./employee";
import { Role } from "./role";

/**
 * 従業員の役割のほかの権限を持つか、誰かの上長（前もって入れた異動の後の上長を含む）か代理承認者になっている人か
 * 人事・労務が仮のパスワードを発行した人を、人事・労務が後からこの立場にできないようにするのに使う。なりすましで承認や権限を使わせないため（AC-K75）
 */
export function isPrivilegedEmployee(
  employees: readonly Employee[],
  employeeId: EmployeeId,
) {
  const target = employees.find(({ id }) => id === employeeId);
  return (
    (target?.roles.some((role) => role !== Role.employee) ?? false) ||
    employees.some(
      (e) =>
        e.managerId === employeeId ||
        e.transfer?.managerId === employeeId ||
        e.delegateId === employeeId,
    )
  );
}
