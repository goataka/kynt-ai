import { approverIdsFor } from "../domain/approval";
import { hasRetiredBy, secondJobIn, type Employee } from "../domain/employee";
import {
  canApplyForConversion,
  isContractNoticeDue,
  needsNonRenewalNotice,
  nonRenewalNoticeDeadline,
} from "../domain/fixed-term-contract";
import { lastDayBefore } from "../domain/leave";
import {
  isSocialInsuranceProspect,
  weeklyMinutesOfMonth,
} from "../domain/social-insurance";
import {
  longestNightStreakOf,
  nightStreakDaysToWarn,
  nightWorkDaysForHealthCheck,
} from "../domain/night";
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
  agreementValidityOf,
  healthCheckThresholdMinutes,
  OvertimeAlertKind,
} from "../domain/overtime-agreement";
import { toBusinessDate, toBusinessTime } from "../domain/business-date";
import { punchKindLabels } from "../domain/punch";
import { RequestStatus } from "../domain/request";
import { addDays } from "../domain/calendar";
import { closingPeriodOf } from "../domain/closing";
import type { Dependencies } from "./dependencies";
import { unrestedLeavesOf, type UnrestedLeave } from "./unrested-leave";
import { leaveSummaryOf } from "./leave";
import { closeStageOf, currentMonthOf } from "./monthly-close";
import { monthlyOvertimeOf, overtimeReportOf } from "./overtime";
import {
  monthlyTimesheetOf,
  rememberingTimesheets,
  workStyleOf,
} from "./timesheet";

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
type Audience = Readonly<{
  manager: boolean;
  executive: boolean;
  /** 本人に見せない時は false。無い時は見せる（雇い止めの予告の知らせ。AC-E39） */
  self?: false;
}>;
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
            message: `${who}は、年次有給休暇をあと${5 - status.takenDays - status.plannedDays}日、${until}までに取る必要があります。足りない日は、人事・労務が本人の意見を聞いて時季を指定します（労働基準法第39条第7項）。`,
          },
        ];
      }
      return [];
    },
  );
}

const remainingOnly = {
  counted: "残りが減ったままです。",
  recount: "人事・労務が、その分を除いて残りを数えます。",
};

/** 休みの種類ごとの、数えたままになっているものと、人事・労務がすること。労働基準法第39条第7項 */
const unrestedCounts: Readonly<
  Record<UnrestedLeave["rest"], Readonly<{ counted: string; recount: string }>>
> = {
  annual: {
    counted: "残りが減り、年5日にも数えたままです。",
    recount:
      "人事・労務が、その分を除いて残りと年5日を数え、足りなければ別の日に取ってもらいます。",
  },
  annualHours: remainingOnly,
  family: remainingOnly,
  compensatory: {
    counted: "代休を使ったことになったままです。",
    recount: "人事・労務が、別の日に代休を取ってもらうかを決めます。",
  },
};

/** 休んだことにならないわけと、その後にすること */
function unrestedTextOf({ date, label, rest, cause }: UnrestedLeave) {
  const place = `承認された${label}の日（${date}）`;
  const { counted, recount } = unrestedCounts[rest];
  if (cause === "worked") {
    return `は、${place}に働いています。${counted}休んだことにならないので、${recount}`;
  }
  if (cause === "overnight") {
    return `は、前の日の勤務が0時を過ぎて、${place}まで続いています。${counted}暦の1日を休んだことにならないので、${recount}`;
  }
  if (cause === "partly") {
    return `は、${place}に、休むはずの時間の半分より多く働いています。${counted}本人に、休めた時間を確かめてください。休めていない時は、${recount}`;
  }
  if (cause === "legalHoliday") {
    return `の${place}は、法定休日です。${counted}変形労働時間制の人の法定休日は、勤務パターンを割り当てても休日のままなので、${recount}`;
  }
  const why =
    cause === "shift"
      ? "その日を休む時は、シフトのタブで、その日に勤務パターンを割り当てます。割り当てを変えられない時と、休日が正しい時は、"
      : "会社の休日、その人の休日の曜日、勤務形態のどれかが、承認の後に変わっています。休日が正しい時は、";
  return `の${place}が、休日になっています。${counted}${why}${recount}`;
}

/**
 * 承認された年次有給休暇などの日が、休日になったか、その日に働いた知らせ。本人、承認者、人事・労務に。D-110、D-111、AC-E50、AC-E51
 * 前の月の初めから後を見る。それより前は、人事・労務が休暇のタブの一覧で確かめる
 */
function unrestedLeaveNotices(
  dependencies: Dependencies,
  employee: Employee,
): (AddressedNotice & Readonly<{ cause: UnrestedLeave["cause"] }>)[] {
  if (hasRetiredBy(employee, toBusinessDate(dependencies.now()))) return [];
  const { closingDay } = dependencies.repositories.settings.get();
  const { first } = closingPeriodOf(
    addMonthsTo(currentMonthOf(dependencies), -1),
    closingDay,
  );
  return unrestedLeavesOf(dependencies, employee, first).map((leave) => ({
    employeeId: employee.id,
    level: "warning",
    audience: toManagerAndHr,
    cause: leave.cause,
    message: `${employee.name}（${employee.id}）${unrestedTextOf(leave)}`,
  }));
}

/**
 * 打刻漏れの知らせ。本人、承認者、人事・労務に。AC-C14
 * 今日が入る月の分と、その前の月の分を見る。それより前は勤務表で確かめる（知らせを軽く保つため）
 */
function missingClockOutNotices(
  dependencies: Dependencies,
  employee: Employee,
): (AddressedNotice & Readonly<{ date: string }>)[] {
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
      date: day.date,
      message: `${who}は、${day.date}の出勤の打刻があり、退勤の打刻がありません（打刻漏れ）。本人が、申請のタブの打刻修正で退勤を足します。`,
    }));
}

/**
 * 上長や人事・労務が本人に代わって出した打刻修正の知らせ。本人と人事・労務に。要件 D-13、AC-D27
 * 本人の申告と違う時刻に直されても、本人が気づいて異を唱えられるようにする（労働時間の適正な把握のガイドライン 4(3)、L-32）
 * 打刻漏れと同じく、対象の日が今日の入る月とその前の月の分を見る。承認待ちと承認済みだけで、差し戻しと取り下げは出さない
 */
function proxyCorrectionNotices(
  dependencies: Dependencies,
  employee: Employee,
): AddressedNotice[] {
  const current = currentMonthOf(dependencies);
  const months = [addMonthsTo(current, -1), current];
  const employees = dependencies.repositories.employees.list();
  const nameOf = (id: string) => employees.find((e) => e.id === id)?.name ?? id;
  return dependencies.repositories.requests
    .list()
    .filter(
      (r) =>
        r.applicantId === employee.id &&
        r.proxyId !== undefined &&
        r.correctedPunch !== undefined &&
        (r.status === RequestStatus.pending ||
          r.status === RequestStatus.approved) &&
        months.includes(r.targetDate.slice(0, "YYYY-MM".length)),
    )
    .map((r) => {
      const punchText = [r.correctedPunch, r.breakEndPunch]
        .filter((punch) => punch !== undefined)
        .map(
          (punch) =>
            `${punchKindLabels[punch.kind]} ${toBusinessTime(punch.punchedAt)}`,
        )
        .join("、");
      const state =
        r.status === RequestStatus.approved ? "承認されました" : "承認待ちです";
      return {
        employeeId: employee.id,
        level: "warning",
        audience: { manager: false, executive: false },
        message: `${employee.name}（${employee.id}）：${nameOf(r.proxyId ?? "")}さんが、${r.targetDate}の打刻修正（${punchText}）を代わりに申請し、${state}。覚えている時刻と違う時は、上長か人事・労務に伝えてください。`,
      };
    });
}

/**
 * 18歳未満の人の時間外、休日、深夜の労働と、使えない勤務形態の知らせ。要件 F-08、AC-F25〜AC-F27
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
  OvertimeAlertKind.specialMonthsNear,
]);

/**
 * 36協定の予告と上限超過は、本人、上長、人事・労務に。上限超過は経営者にも。AC-F01〜AC-F06
 * 月末の見込みの予告も、本人、上長、人事・労務に。AC-F15
 * 月80時間を超えた時間は、本人と人事・労務に。AC-F07。まだ申し出ていない月は、医師の面接指導を申し出られることも出す。AC-F30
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

/**
 * 副業・兼業の管理モデルで、自社の上限を超えた知らせ。本人、上長、人事・労務、経営者に。AC-F21、L-56
 * 数えるのは法定外と休日労働の合計。自社が後に契約した人は、勤務表の計算で働いた時間のすべてが法定外になるため、同じ数え方で働いた時間のすべてになる（AC-C28）
 * 今日が入る月の分だけを見る
 */
function secondJobNotices(
  dependencies: Dependencies,
  employee: Employee,
): AddressedNotice[] {
  const month = currentMonthOf(dependencies);
  const { closingDay } = dependencies.repositories.settings.get();
  const job = secondJobIn(employee, closingPeriodOf(month, closingDay));
  if (job === undefined) return [];
  const time = monthlyOvertimeOf(dependencies, employee, month);
  const minutes = time.legalOvertimeMinutes + time.legalHolidayMinutes;
  if (minutes <= job.ownLimitHours * 60) return [];
  return [
    {
      employeeId: employee.id,
      level: "violation",
      audience: { manager: true, executive: true },
      message: `${employee.name}（${employee.id}）：${month}の自社での法定外と休日労働が${hoursOf(minutes)}で、副業・兼業で決めた自社の上限${job.ownLimitHours}時間を超えました。`,
    },
  ];
}

/**
 * 社会保険に入っていない短時間の人の、加入の見込みの知らせ。本人と人事・労務に。AC-F36、L-60
 * 今日が入る月の前の2か月の実労働が、どちらも週20時間以上（1か月の時間を12分の52で割る）の時に出す。退職した人には出さない
 */
function socialInsuranceNotices(
  dependencies: Dependencies,
  employee: Employee,
): AddressedNotice[] {
  if (employee.shortTimeUninsured !== true) return [];
  if (hasRetiredBy(employee, toBusinessDate(dependencies.now()))) return [];
  const current = currentMonthOf(dependencies);
  const months = [-2, -1].map((count) => {
    const month = addMonthsTo(current, count);
    const time = monthlyOvertimeOf(dependencies, employee, month);
    return { month, minutes: time.actualMinutes ?? time.workingMinutes };
  });
  if (!isSocialInsuranceProspect(months.map((m) => m.minutes))) return [];
  const weekly = months
    .map((m) => `${m.month}は週${hoursOf(weeklyMinutesOfMonth(m.minutes))}`)
    .join("、");
  return [
    {
      employeeId: employee.id,
      level: "warning",
      audience: { manager: false, executive: false },
      message: `${employee.name}（${employee.id}）：実際の労働時間が2か月続けて週20時間以上です（${weekly}）。この状態が続くか、続く見込みの時は、3か月目の初日から社会保険の加入の対象です。雇用の期間、学生か、会社の規模の要件を確かめてください。`,
    },
  ];
}

/**
 * 有期の契約の知らせ。満了の60日前から満了日まで出す。AC-E39、L-62
 * 雇い止めの予告が要る人（3回以上の更新か、満了の時に1年を超えて働いている人）は、人事・労務だけに予告の期限を知らせる。
 * 無期への転換を申し込める人は、本人と人事・労務に知らせる。退職した人には出さない
 */
function fixedTermContractNotices(
  dependencies: Dependencies,
  employee: Employee,
): AddressedNotice[] {
  const contract = employee.fixedTermContract;
  if (contract === undefined) return [];
  const today = toBusinessDate(dependencies.now());
  if (hasRetiredBy(employee, today)) return [];
  if (!isContractNoticeDue(contract, today)) return [];
  const who = `${employee.name}（${employee.id}）`;
  const notices: AddressedNotice[] = [];
  if (needsNonRenewalNotice(contract)) {
    const deadline = nonRenewalNoticeDeadline(contract);
    notices.push({
      employeeId: employee.id,
      level: "warning",
      audience: { manager: false, executive: false, self: false },
      message: `${who}：有期の契約が${contract.until}に満了します。更新しない時は、${deadline}までに本人に予告します${today > deadline ? "（期限を過ぎています）" : ""}。3回以上更新したか、1年を超えて働いている人のためです（有期労働契約の締結、更新、雇止め等に関する基準第2条）。更新する時は、満了日と更新の回数を直してください。`,
    });
  }
  if (canApplyForConversion(contract)) {
    notices.push({
      employeeId: employee.id,
      level: "warning",
      audience: { manager: false, executive: false },
      message: `${who}：有期の契約を通算した期間が5年を超えます。${contract.until}までに申し込むと、次の日から期間の定めのない契約に変わります（労働契約法第18条）。更新する時は、申し込めることと、変わった後の労働条件を書面で示します（労働基準法施行規則第5条）。`,
    });
  }
  return notices;
}

/**
 * 深夜業の回数の知らせ。今日が入る月に、深夜を含む勤務が4日以上ある人を、本人と人事・労務に知らせる
 * 6か月以内ごとに1回の健康診断（特定業務従事者の健康診断）の対象になる。AC-F23、L-57
 */
function nightWorkHealthNotices(
  dependencies: Dependencies,
  employee: Employee,
): AddressedNotice[] {
  const month = currentMonthOf(dependencies);
  const { nightWorkDays } = monthlyTimesheetOf(
    dependencies,
    employee,
    month,
  ).result;
  if (nightWorkDays < nightWorkDaysForHealthCheck) return [];
  return [
    {
      employeeId: employee.id,
      level: "warning",
      audience: { manager: false, executive: false },
      message: `${employee.name}（${employee.id}）：${month}に深夜（22時から翌5時）を含む勤務が${nightWorkDays}日あります。深夜業に常時従事する人として、6か月以内ごとに1回の健康診断の対象です。`,
    },
  ];
}

/**
 * 深夜を含む勤務が3日続いた時の知らせ。本人、上長、人事・労務に。法令の知らせではない。AC-F24
 * 月をまたぐ並びも数えるため、前の月から見て、並びの最後の日が今日の入る月にある時に出す
 */
function nightStreakNotices(
  dependencies: Dependencies,
  employee: Employee,
): AddressedNotice[] {
  const current = currentMonthOf(dependencies);
  const { closingDay } = dependencies.repositories.settings.get();
  const { first } = closingPeriodOf(current, closingDay);
  const days = [addMonthsTo(current, -1), current].flatMap(
    (month) => monthlyTimesheetOf(dependencies, employee, month).result.days,
  );
  const streak = longestNightStreakOf(days, first);
  if (streak === undefined || streak.days < nightStreakDaysToWarn) {
    return [];
  }
  return [
    {
      employeeId: employee.id,
      level: "warning",
      audience: toManagerAndHr,
      message: `${employee.name}（${employee.id}）：${streak.lastDate}まで、深夜を含む勤務が${streak.days}日続いています。続く夜勤は2回までを目安に、休みや日勤を挟めるかを見直します。`,
    },
  ];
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
 * 受け付けるまで出し続ける。労働安全衛生規則第52条の3。受け入れ基準 AC-F31、AC-F32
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
  if (viewer.roles.includes("hr")) return true;
  if (viewer.id === about.id) return audience.self !== false;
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
  return labeledNoticesFor(dependencies, user).map(
    ({ employeeId, level, message }) => ({ employeeId, level, message }),
  );
}

/**
 * 画面に出す順に並べた知らせ。上限超過、法令で知らせるもの（年5日、36協定の予告、月80時間）、打刻漏れの順
 * 画面の上に1件だけを出して畳む時に、法令の知らせが後ろに回らないようにする。AC-K45、L-04、L-05、L-12、L-41
 */
export function rankedNoticesFor(
  dependencies: Dependencies,
  user: Employee,
): LabeledNotice[] {
  const rank = (notice: LabeledNotice) =>
    notice.level === "violation" ? 0 : notice.legal ? 1 : 2;
  return labeledNoticesFor(dependencies, user).sort(
    (a, b) => rank(a) - rank(b),
  );
}

/**
 * 法令で知らせるものかの印を付けた知らせ。年5日と36協定と月80時間は法令、打刻漏れは法令でない
 * correctionDate は、本人の打刻漏れの日。画面はこの日の打刻修正へ1回で進めるようにする（X-09、使いやすさの目標 T-5）
 */
export type LabeledNotice = Notice &
  Readonly<{
    legal: boolean;
    correctionDate: string | undefined;
    kind: NoticeKind;
  }>;

/** 何についての知らせか。画面は、これを見て直しに行く先を決める。AC-K107 */
export type NoticeKind =
  | "agreement"
  | "missingPunch"
  | "leave"
  | "leaveShift"
  | "overtime"
  | "secondJob"
  | "nightWork"
  | "socialInsurance"
  | "contract"
  | "minor"
  | "healthInterview"
  | "proxyCorrection"
  | "nightStreak";

/**
 * 36協定の有効期間の知らせ。会社に1つで、人事・労務、システム管理者、経営者に出す。要件 F-12、AC-F29
 * 切れる30日前から予告し、切れた後は上限超過と同じ重さで出す（協定の無い時間外と休日労働は違反になる）
 * 有効期間が入っていない時は、入れるよう予告する（D-068、AC-F42）
 */
function agreementValidityNotices(
  dependencies: Dependencies,
  user: Employee,
  today: string,
): LabeledNotice[] {
  const isCompanyViewer = user.roles.some(
    (role) => role === "hr" || role === "admin" || role === "executive",
  );
  if (!isCompanyViewer) return [];
  const { overtimeAgreement } = dependencies.repositories.settings.get();
  const validity = agreementValidityOf(overtimeAgreement, today);
  if (validity === undefined) return [];
  const notice =
    validity.kind === "missing"
      ? {
          level: "warning" as const,
          message:
            "36協定の有効期間が入っていません。協定に定めた有効期間を、36協定のタブで入れてください。入れると、切れる30日前から知らせます。労働協約による協定で期間の定めが無い時は、労働協約の有効期間を入れます。",
        }
      : validity.kind === "expired"
        ? {
            level: "violation" as const,
            message: `36協定の有効期間が${validity.validTo}で切れています。新しい協定を結んで届け出るまで、時間外と休日の労働はさせられません。届け出た協定を36協定のタブで登録してください。`,
          }
        : {
            level: "warning" as const,
            message: `36協定の有効期間が${validity.validTo}で切れます（あと${validity.daysLeft}日）。新しい協定を結び、届け出てください。`,
          };
  return [
    {
      employeeId: "company",
      ...notice,
      legal: true,
      correctionDate: undefined,
      kind: "agreement",
    },
  ];
}

function labeledNoticesFor(
  current: Dependencies,
  user: Employee,
): LabeledNotice[] {
  const dependencies = rememberingTimesheets(current);
  const employees = dependencies.repositories.employees.list();
  const today = toBusinessDate(dependencies.now());
  return [
    ...agreementValidityNotices(dependencies, user, today),
    ...employeeNoticesFor(dependencies, user, employees, today),
  ];
}

const labeled = (
  kind: NoticeKind,
  legal: boolean,
  notices: readonly AddressedNotice[],
) =>
  notices.map((notice) => ({
    ...notice,
    legal,
    correctionDate: undefined,
    kind,
  }));

function employeeNoticesFor(
  dependencies: Dependencies,
  user: Employee,
  employees: readonly Employee[],
  today: string,
): LabeledNotice[] {
  // 見られる知らせが1つも無い人は、知らせを求めない。全員の分を毎回求めると、人数が多い時に画面が遅くなる。docs/references/data-volume.md
  const widest: Audience = { manager: true, executive: true };
  return employees
    .filter((employee) => canSee(user, employee, widest, employees, today))
    .flatMap((employee) =>
      [
        ...missingClockOutNotices(dependencies, employee).map(
          ({ date, ...notice }) =>
            employee.id === user.id
              ? {
                  ...notice,
                  // 直し方は、知らせの横の「（日）の打刻修正を申請する」のボタンが示すため、文では繰り返さない（帯を短くする、目標 T-1）
                  message: `${date}の退勤の打刻がありません（打刻漏れ）。`,
                  legal: false,
                  correctionDate: date,
                  kind: "missingPunch" as const,
                }
              : {
                  ...notice,
                  legal: false,
                  correctionDate: undefined,
                  kind: "missingPunch" as const,
                },
        ),
        ...labeled("leave", true, leaveNotices(dependencies, employee)),
        ...unrestedLeaveNotices(dependencies, employee).map(
          ({ cause, ...notice }) => ({
            ...notice,
            legal: true,
            correctionDate: undefined,
            kind:
              cause === "shift" ? ("leaveShift" as const) : ("leave" as const),
          }),
        ),
        ...labeled("overtime", true, overtimeNotices(dependencies, employee)),
        ...labeled("secondJob", true, secondJobNotices(dependencies, employee)),
        ...labeled(
          "nightWork",
          true,
          nightWorkHealthNotices(dependencies, employee),
        ),
        ...labeled(
          "socialInsurance",
          true,
          socialInsuranceNotices(dependencies, employee),
        ),
        ...labeled(
          "contract",
          true,
          fixedTermContractNotices(dependencies, employee),
        ),
        ...labeled("minor", true, minorNotices(dependencies, employee)),
        ...labeled(
          "healthInterview",
          true,
          healthInterviewNotices(dependencies, employee),
        ),
        ...labeled(
          "proxyCorrection",
          false,
          proxyCorrectionNotices(dependencies, employee),
        ),
        ...labeled(
          "nightStreak",
          false,
          nightStreakNotices(dependencies, employee),
        ),
      ]
        .filter((notice) =>
          canSee(user, employee, notice.audience, employees, today),
        )
        .map(({ employeeId, level, message, legal, correctionDate, kind }) => ({
          employeeId,
          level,
          message,
          legal,
          correctionDate,
          kind,
        })),
    );
}
