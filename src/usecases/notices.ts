import { approverIdsFor } from "../domain/approval";
import { hasRetiredBy, type Employee } from "../domain/employee";
import { lastDayBefore } from "../domain/leave";
import {
  isForbiddenStyleForMinor,
  isMinorOn,
  minorWorkProblemsOf,
} from "../domain/minor-worker";
import { workStyleKindLabels } from "../domain/work-style";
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
import { monthlyTimesheetOf, workStyleOf } from "./timesheet";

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

/**
 * 18歳未満の人の時間外、休日、深夜の労働と、使えない勤務形態の知らせ。要件 F-08、AC-F20〜AC-F22
 * 法令に反するため violation とし、本人、承認者、人事・労務、経営者に出す
 * 打刻漏れと同じく、今日が入る月の分と、その前の月の分を見る
 */
function minorNotices(
  dependencies: Dependencies,
  employee: Employee,
): AddressedNotice[] {
  if (employee.adultDate === undefined) return [];
  const today = toBusinessDate(dependencies.now());
  const current = currentMonthOf(dependencies);
  const previous = addMonthsTo(current, -1);
  const who = `${employee.name}（${employee.id}）`;
  const audience: Audience = { manager: true, executive: true };
  const workNotices = [previous, current]
    .flatMap(
      (month) => monthlyTimesheetOf(dependencies, employee, month).result.days,
    )
    .filter((day) => isMinorOn(employee, day.date))
    .flatMap((day): AddressedNotice[] => {
      const problems = minorWorkProblemsOf(day);
      if (problems.length === 0) return [];
      return [
        {
          employeeId: employee.id,
          level: "violation",
          audience,
          message: `${who}は18歳未満で、${day.date}に${problems.join("、")}の労働があります。18歳未満の人には、法定の時間を超える労働、法定休日の労働、22時から5時の労働をさせられません（労働基準法第60条、第61条）。`,
        },
      ];
    });
  const style = workStyleOf(dependencies, employee, today);
  const styleNotices: AddressedNotice[] =
    isMinorOn(employee, today) && isForbiddenStyleForMinor(style)
      ? [
          {
            employeeId: employee.id,
            level: "violation",
            audience,
            message: `${who}は18歳未満で、勤務形態が${workStyleKindLabels[style.kind]}です。18歳未満の人には、フレックスと変形労働時間制を使えません（労働基準法第60条）。従業員のタブで勤務形態を変えます。`,
          },
        ]
      : [];
  return [...styleNotices, ...workNotices];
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
 * 月80時間を超えた時間は、本人と人事・労務に。AC-F07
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
        ...minorNotices(dependencies, employee),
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
