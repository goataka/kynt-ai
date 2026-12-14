import { approverIdsFor } from "../domain/approval";
import { hasRetiredBy, type Employee } from "../domain/employee";
import { lastDayBefore } from "../domain/leave";
import { CloseStage } from "../domain/monthly-close";
import {
  addMonthsTo,
  agreementMonthsUntil,
  healthCheckThresholdMinutes,
  OvertimeAlertKind,
} from "../domain/overtime-agreement";
import { toBusinessDate } from "../domain/business-date";
import { addDays } from "../domain/calendar";
import { closingPeriodOf } from "../domain/closing";
import type { Dependencies } from "./dependencies";
import { leaveSummaryOf } from "./leave";
import { closeStageOf, currentMonthOf } from "./monthly-close";
import { overtimeReportOf } from "./overtime";
import { monthlyTimesheetOf } from "./timesheet";

export type Notice = Readonly<{
  /** 誰についての知らせか */
  employeeId: string;
  level: "warning" | "violation";
  message: string;
}>;

/**
 * 本人のほかに知らせる相手。人事・労務には、いつも知らせる
 * manager は、その人の申請を承認できる人（直属の上長と代理承認者）。承認の相手とそろえる
 */
type Audience = Readonly<{ manager: boolean; executive: boolean }>;
type AddressedNotice = Notice & Readonly<{ audience: Audience }>;

const toManagerAndHr: Audience = { manager: true, executive: false };

/** 年5日の知らせ。退職日を過ぎた人には出さない。AC-E04 */
function leaveNotices(
  dependencies: Dependencies,
  employee: Employee,
): AddressedNotice[] {
  if (hasRetiredBy(employee, toBusinessDate(dependencies.now()))) return [];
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

/**
 * 打刻漏れの知らせ。本人、承認者、人事・労務に。AC-C14
 * 今日が入る月の分と、その前の月の分を見る。それより前は勤務表で確かめる（知らせを軽く保つため）
 */
function missingClockOutNotices(
  dependencies: Dependencies,
  employee: Employee,
): AddressedNotice[] {
  const current = currentMonthOf(dependencies);
  const previous = addMonthsTo(current, -1);
  const who = `${employee.name}（${employee.id}）`;
  return [previous, current]
    .flatMap(
      (month) => monthlyTimesheetOf(dependencies, employee, month).result.days,
    )
    .filter((day) => day.missingClockOut)
    .map((day) => ({
      employeeId: employee.id,
      level: "warning",
      audience: toManagerAndHr,
      message: `${who}は、${day.date}の出勤の打刻があり、退勤の打刻がありません（打刻漏れ）。本人が、申請のタブの打刻修正で退勤を足します。`,
    }));
}

/** 期間が終わった後に、前の期間の月80時間の知らせを出し続ける日数。L-41 */
const healthNoticeDays = 14;

const hoursOf = (minutes: number) => {
  const m = minutes % 60;
  return `${Math.floor(minutes / 60)}時間${m === 0 ? "" : `${m}分`}`;
};

/** 対象期間の累計で数える予告と上限超過。同じ対象期間なら、後の月の数が前の月の数を含む */
const cumulativeAlertKinds: ReadonlySet<OvertimeAlertKind> = new Set([
  OvertimeAlertKind.yearlyNear,
  OvertimeAlertKind.yearlyOver,
  OvertimeAlertKind.specialYearlyNear,
  OvertimeAlertKind.specialYearlyOver,
  OvertimeAlertKind.specialMonthsOver,
]);

/**
 * 36協定の予告と上限超過は、本人、上長、人事・労務に。上限超過は経営者にも。AC-F01〜AC-F06
 * 月末の見込みの予告も、本人、上長、人事・労務に。AC-F15
 * 月80時間を超えた時間は、本人と人事・労務に。AC-F07。まだ申し出ていない月は、医師の面接指導を申し出られることも出す。AC-F23
 * 今日が入る月の分（締め日に合わせる）と、前の月の分を出す。AC-F17、AC-G07
 * 前の月の36協定の予告と上限超過は、その人の前の月を締めるまで出す
 * 前の月の月80時間の知らせは、締めたかどうかによらず、その期間が終わってから2週間（healthNoticeDays）出し続ける。安衛則第52条の2第3項の「おおむね2週間以内」に合わせる。製品企画の答え（2026-12-14）
 */
function overtimeNotices(
  dependencies: Dependencies,
  employee: Employee,
): AddressedNotice[] {
  const current = currentMonthOf(dependencies);
  const previous = addMonthsTo(current, -1);
  const { overtimeAgreement, closingDay } =
    dependencies.repositories.settings.get();
  const today = toBusinessDate(dependencies.now());
  const sameAgreementYear = agreementMonthsUntil(
    current,
    overtimeAgreement.startMonth,
  ).includes(previous);
  const previousOpen =
    closeStageOf(dependencies, employee.id, previous) !== CloseStage.closed;
  const previousHealthShown =
    today <=
    addDays(closingPeriodOf(previous, closingDay).last, healthNoticeDays);
  return [
    ...overtimeNoticesOf(dependencies, employee, previous, {
      agreement: previousOpen,
      health: previousHealthShown,
      skipCumulative: sameAgreementYear,
      labelMonth: true,
    }),
    ...overtimeNoticesOf(dependencies, employee, current, {
      agreement: true,
      health: true,
      skipCumulative: false,
      labelMonth: false,
    }),
  ];
}

function overtimeNoticesOf(
  dependencies: Dependencies,
  employee: Employee,
  month: string,
  options: Readonly<{
    /** 36協定の予告と上限超過を出す */
    agreement: boolean;
    /** 月80時間を超えた時間の知らせを出す */
    health: boolean;
    /** 対象期間の累計の知らせを出さない。同じ対象期間の後の月の知らせが含むため */
    skipCumulative: boolean;
    /** 月の入っていない文の前に、どの月の分かを書く */
    labelMonth: boolean;
  }>,
): AddressedNotice[] {
  if (!options.agreement && !options.health) return [];
  const today = toBusinessDate(dependencies.now());
  const report = overtimeReportOf(dependencies, employee, month, today);
  const who = `${employee.name}（${employee.id}）`;
  const agreementNotices = (
    options.agreement ? (report.status?.alerts ?? []) : []
  )
    .filter(
      (alert) =>
        !(options.skipCumulative && cumulativeAlertKinds.has(alert.kind)),
    )
    .map((alert): AddressedNotice => ({
      employeeId: employee.id,
      level: alert.level === "exceeded" ? "violation" : "warning",
      audience: { manager: true, executive: alert.level === "exceeded" },
      message:
        options.labelMonth && !alert.message.startsWith(month)
          ? `${who}：${month}分の${alert.message}`
          : `${who}：${alert.message}`,
    }));
  const healthNotices: AddressedNotice[] =
    options.health && report.healthExcessMinutes > healthCheckThresholdMinutes
      ? [
          {
            employeeId: employee.id,
            level: "warning",
            audience: { manager: false, executive: false },
            message: `${who}：${month}の、週40時間を超えて働いた時間が${hoursOf(report.healthExcessMinutes)}で、80時間を超えました。${
              hasRequested(dependencies, employee, month)
                ? ""
                : "疲労がたまっていれば、本人が申請のタブで医師の面接指導を申し出られます（労働安全衛生法第66条の8）。"
            }`,
          },
        ]
      : [];
  return [...agreementNotices, ...healthNotices];
}

const hasRequested = (
  dependencies: Dependencies,
  employee: Employee,
  month: string,
) => requestsOf(dependencies, employee).some((r) => r.month === month);

const requestsOf = (dependencies: Dependencies, employee: Employee) =>
  dependencies.repositories.healthInterviewRequests
    .list()
    .filter((r) => r.employeeId === employee.id);

/**
 * 医師の面接指導の申出を、人事・労務がまだ受け付けていない知らせ。本人と人事・労務に出し、上長と経営者には出さない
 * 受け付けるまで出し続ける。労働安全衛生規則第52条の3。受け入れ基準 AC-F24、AC-F25
 */
function healthInterviewNotices(
  dependencies: Dependencies,
  employee: Employee,
): AddressedNotice[] {
  const who = `${employee.name}（${employee.id}）`;
  return requestsOf(dependencies, employee)
    .filter((r) => r.acceptedOn === undefined)
    .map((r) => ({
      employeeId: employee.id,
      level: "warning",
      audience: { manager: false, executive: false },
      message: `${who}：${r.month}分の医師の面接指導の申出（${r.requestedOn}）を、人事・労務がまだ受け付けていません。人事・労務が「36協定」のタブで受け付け、遅滞なく面接指導を手配します（労働安全衛生規則第52条の3）。`,
    }));
}

function canSee(
  viewer: Employee,
  about: Employee,
  audience: Audience,
  employees: readonly Employee[],
  today: string,
): boolean {
  if (viewer.id === about.id) return true;
  if (viewer.roles.includes("hr")) return true;
  if (audience.executive && viewer.roles.includes("executive")) return true;
  return (
    audience.manager &&
    approverIdsFor(about.id, employees, today).includes(viewer.id)
  );
}

/** ログインした人に見せる知らせ */
export function noticesFor(
  dependencies: Dependencies,
  user: Employee,
): Notice[] {
  const employees = dependencies.repositories.employees.list();
  const today = toBusinessDate(dependencies.now());
  // 見られる知らせが1つも無い人は、知らせを求めない。全員の分を毎回求めると、人数が多い時に画面が遅くなる。docs/references/data-volume.md
  const widest: Audience = { manager: true, executive: true };
  return employees
    .filter((employee) => canSee(user, employee, widest, employees, today))
    .flatMap((employee) =>
      [
        ...missingClockOutNotices(dependencies, employee),
        ...leaveNotices(dependencies, employee),
        ...overtimeNotices(dependencies, employee),
        ...healthInterviewNotices(dependencies, employee),
      ]
        .filter((notice) =>
          canSee(user, employee, notice.audience, employees, today),
        )
        .map(({ employeeId, level, message }) => ({
          employeeId,
          level,
          message,
        })),
    );
}
