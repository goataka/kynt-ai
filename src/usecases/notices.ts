import type { Employee } from "../domain/employee";
import { lastDayBefore } from "../domain/leave";
import { healthCheckThresholdMinutes } from "../domain/overtime-agreement";
import { toBusinessDate } from "../domain/business-date";
import type { Dependencies } from "./dependencies";
import { leaveSummaryOf } from "./leave";
import { overtimeReportOf } from "./overtime";

export type Notice = Readonly<{
  /** 誰についての知らせか */
  employeeId: string;
  level: "warning" | "violation";
  message: string;
}>;

/** 本人のほかに知らせる相手。人事・労務には、いつも知らせる */
type Audience = Readonly<{ manager: boolean; executive: boolean }>;
type AddressedNotice = Notice & Readonly<{ audience: Audience }>;

const toManagerAndHr: Audience = { manager: true, executive: false };

function leaveNotices(
  dependencies: Dependencies,
  employee: Employee,
): AddressedNotice[] {
  const who = `${employee.name}（${employee.id}）`;
  return leaveSummaryOf(dependencies, employee).fiveDays.flatMap(
    (status): AddressedNotice[] => {
      const until = lastDayBefore(status.deadline);
      if (status.missed) {
        return [
          {
            employeeId: employee.id,
            level: "violation",
            audience: toManagerAndHr,
            message: `${who}は、${status.grantDate}に付与された年次有給休暇を${until}までに5日取れていません（${status.takenDays}日）。`,
          },
        ];
      }
      if (status.needsNotice) {
        return [
          {
            employeeId: employee.id,
            level: "warning",
            audience: toManagerAndHr,
            message: `${who}は、年次有給休暇をあと${5 - status.takenDays}日、${until}までに取る必要があります。`,
          },
        ];
      }
      return [];
    },
  );
}

const hoursOf = (minutes: number) => {
  const m = minutes % 60;
  return `${Math.floor(minutes / 60)}時間${m === 0 ? "" : `${m}分`}`;
};

/**
 * 36協定の予告と上限超過は、本人、上長、人事・労務に。上限超過は経営者にも。AC-F01〜AC-F06
 * 月80時間を超えた時間は、本人と人事・労務に。AC-F07
 */
function overtimeNotices(
  dependencies: Dependencies,
  employee: Employee,
): AddressedNotice[] {
  const month = toBusinessDate(dependencies.now()).slice(0, "YYYY-MM".length);
  const report = overtimeReportOf(dependencies, employee, month);
  const who = `${employee.name}（${employee.id}）`;
  const agreementNotices = (report.status?.alerts ?? []).map(
    (alert): AddressedNotice => ({
      employeeId: employee.id,
      level: alert.level === "exceeded" ? "violation" : "warning",
      audience: { manager: true, executive: alert.level === "exceeded" },
      message: `${who}：${alert.message}`,
    }),
  );
  const healthNotices: AddressedNotice[] =
    report.healthExcessMinutes > healthCheckThresholdMinutes
      ? [
          {
            employeeId: employee.id,
            level: "warning",
            audience: { manager: false, executive: false },
            message: `${who}：${month}の、週40時間を超えて働いた時間が${hoursOf(report.healthExcessMinutes)}で、80時間を超えました。`,
          },
        ]
      : [];
  return [...agreementNotices, ...healthNotices];
}

function canSee(
  viewer: Employee,
  about: Employee,
  audience: Audience,
): boolean {
  if (viewer.id === about.id) return true;
  if (viewer.roles.includes("hr")) return true;
  if (audience.executive && viewer.roles.includes("executive")) return true;
  return (
    audience.manager &&
    viewer.roles.includes("manager") &&
    about.managerId === viewer.id
  );
}

/** ログインした人に見せる知らせ */
export function noticesFor(
  dependencies: Dependencies,
  user: Employee,
): Notice[] {
  return dependencies.repositories.employees.list().flatMap((employee) =>
    [
      ...leaveNotices(dependencies, employee),
      ...overtimeNotices(dependencies, employee),
    ]
      .filter((notice) => canSee(user, employee, notice.audience))
      .map(({ employeeId, level, message }) => ({
        employeeId,
        level,
        message,
      })),
  );
}
