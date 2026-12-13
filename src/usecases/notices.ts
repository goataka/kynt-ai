import type { Employee } from "../domain/employee";
import { lastDayBefore } from "../domain/leave";
import type { Dependencies } from "./dependencies";
import { leaveSummaryOf } from "./leave";

export type Notice = Readonly<{
  /** 誰についての知らせか */
  employeeId: string;
  level: "warning" | "violation";
  message: string;
}>;

/** その人に見せる相手。本人、上長には部下、人事・労務には全員。要件 E-03 */
export function noticeTargetsOf(
  user: Employee,
  employees: readonly Employee[],
) {
  if (user.roles.includes("hr")) return employees;
  return employees.filter(
    (e) =>
      e.id === user.id ||
      (user.roles.includes("manager") && e.managerId === user.id),
  );
}

function leaveNotices(
  dependencies: Dependencies,
  employee: Employee,
): Notice[] {
  return leaveSummaryOf(dependencies, employee).fiveDays.flatMap(
    (status): Notice[] => {
      const who = `${employee.name}（${employee.id}）`;
      const until = lastDayBefore(status.deadline);
      if (status.missed) {
        return [
          {
            employeeId: employee.id,
            level: "violation",
            message: `${who}は、${status.grantDate}に付与された年次有給休暇を${until}までに5日取れていません（${status.takenDays}日）。`,
          },
        ];
      }
      if (status.needsNotice) {
        return [
          {
            employeeId: employee.id,
            level: "warning",
            message: `${who}は、年次有給休暇をあと${5 - status.takenDays}日、${until}までに取る必要があります。`,
          },
        ];
      }
      return [];
    },
  );
}

/** ログインした人に見せる知らせ */
export function noticesFor(
  dependencies: Dependencies,
  user: Employee,
): Notice[] {
  const employees = dependencies.repositories.employees.list();
  return noticeTargetsOf(user, employees).flatMap((employee) =>
    leaveNotices(dependencies, employee),
  );
}
