import { approverIdsFor } from "./approval";
import type { Employee } from "./employee";
import type { Role } from "./role";

/**
 * 見られる人。本人と、自分が承認する部下。広く見られる権限なら全員。要件 J-02
 * 受け入れ基準 AC-J01：上長は自分の部下だけが見える
 */
export function visibleEmployeesOf(
  viewer: Employee,
  employees: readonly Employee[],
  wideRoles: readonly Role[],
  today: string,
): Employee[] {
  if (wideRoles.some((role) => viewer.roles.includes(role))) {
    return [...employees];
  }
  return employees.filter(
    (e) =>
      e.id === viewer.id ||
      approverIdsFor(e.id, employees, today).includes(viewer.id),
  );
}

/** 勤務表を広く見られる権限 */
export const timesheetWideRoles: readonly Role[] = [
  "hr",
  "admin",
  "auditor",
  // 給与の担当は、給与に使う数を確かめるために全員の勤務表を読む。要件 K-32
  "payroll",
];
