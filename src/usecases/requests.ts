import { leaveTextOn } from "./leave-text";
import { AbsenceKind, absenceOn, describeAbsence } from "../domain/absence";
import {
  approverIdsFor,
  canDecide,
  delegatedManagerIdOf,
  onBehalfText,
  secondApproverIdsFor,
} from "../domain/approval";
import {
  familyLeaveStatusOf,
  isFamilyLeaveType,
  type FamilyLeaveStatus,
} from "../domain/family-leave";
import { familyLeaveCountOf, familyLeaveDayHoursOn } from "./family-leave";
import {
  fromBusinessDateTime,
  instantText,
  isDateText,
  isInstantText,
  toBusinessDate,
  toBusinessTime,
} from "../domain/business-date";
import { effectivePunches } from "../domain/effective-punches";
import {
  hasRetiredBy,
  type Employee,
  type EmployeeId,
} from "../domain/employee";
import { PunchKind, punchKindLabels } from "../domain/punch";
import {
  RequestKind,
  requestKindLabels,
  RequestStatus,
  RequestTiming,
  requestTimingLabels,
  timedRequestKinds,
  requestStatusLabels,
  type AttendanceRequest,
  type CorrectedPunch,
} from "../domain/request";
import {
  annualLeaveBalance,
  hourlyAnnualLeaveHoursIn,
  hourlyAnnualLeaveMaxDays,
  annualLeaveTypeId,
  type LeaveDetail,
  LeaveUnit,
  leaveDaysOf,
  leavesOverlap,
  leaveUnitLabels,
} from "../domain/leave";
import { splitIntervals } from "../domain/work-intervals";
import { effectivePunchesOf } from "./attendance";
import { workDateGroupsOf } from "./work-dates";
import { addDays } from "../domain/calendar";
import { withField } from "./input-field";
import { actorOf } from "./actor";
import { recordAudit } from "./audit";
import { annualLeaveGrantsOf, takenLeaveOf, takenLeavesOf } from "./leave";
import { isDecidedHoliday } from "./timesheet";
import type { Dependencies } from "./dependencies";
import { assertNotRetired } from "./employment";
import {
  assertNotClosed,
  closeStageOf,
  isClosedOn,
  reopenChangedMonths,
} from "./monthly-close";
import { monthOfDate } from "../domain/closing";
import { CloseStage } from "../domain/monthly-close";
import {
  compensatoryLeaveProblemOf,
  holidaySwapApprovalProblemOf,
  holidaySwapProblemOf,
} from "./substitute-holiday";

export class RequestRuleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RequestRuleError";
  }
}

export type SubmitInput = Readonly<{
  applicantId: EmployeeId;
  kind: RequestKind;
  targetDate: string;
  reason: string;
  correctedPunch: CorrectedPunch | undefined;
  /** 休憩の始まりと一緒に直す、休憩の終わりの打刻。AC-D33 */
  breakEndPunch?: CorrectedPunch | undefined;
  leave?: LeaveDetail | undefined;
  plannedMinutes?: number | undefined;
  swapDate?: string | undefined;
  sourceRequestId?: string | undefined;
  /** 本人に代わって申請する人。承認者か人事・労務だけ。要件 D-11、AC-D26 */
  proxyId?: EmployeeId | undefined;
  /** 差し戻された申請の「直して出し直す」から出した時の、元の申請。本人の差し戻された申請でない時は残さない（AC-D38） */
  resubmitsId?: string | undefined;
}>;

/**
 * 本人に代わって申請できる人か。その人の申請を承認できる人（直属の上長と代理承認者）と、人事・労務。要件 D-11、AC-D26
 * 現場で打刻や申請を忘れた人の分を、上長や人事が埋められるようにする。代わりに申請した人は申請と監査ログに残す
 */
export function canSubmitFor(
  dependencies: Dependencies,
  proxyId: EmployeeId,
  applicantId: EmployeeId,
) {
  if (proxyId === applicantId) return true;
  const employees = dependencies.repositories.employees.list();
  const proxy = employees.find(({ id }) => id === proxyId);
  if (proxy === undefined) return false;
  const today = toBusinessDate(dependencies.now());
  if (hasRetiredBy(proxy, today)) return false;
  if (proxy.roles.includes("hr")) return true;
  return approverIdsFor(applicantId, employees, today).includes(proxyId);
}

/** 代わりに申請できる相手。本人は入れない。人事・労務は全員、承認者はその部下。退職した人は入れない */
export function proxyTargetsOf(
  dependencies: Dependencies,
  proxyId: EmployeeId,
): readonly Employee[] {
  const today = toBusinessDate(dependencies.now());
  return dependencies.repositories.employees
    .list()
    .filter(
      (e) =>
        e.id !== proxyId &&
        !hasRetiredBy(e, today) &&
        canSubmitFor(dependencies, proxyId, e.id),
    );
}

/** 子の看護等休暇と介護休暇の申請の決まり。対象の人数が無いか、年度の日数を超える時は出せない。AC-E35 */
function familyLeaveProblemOf(status: FamilyLeaveStatus) {
  const name = status.typeId === "childCare" ? "子の看護等休暇" : "介護休暇";
  const target = status.typeId === "childCare" ? "子" : "家族";
  if (status.count <= 0) {
    return `${name}の対象の${target}の人数が登録されていません。人事・労務に登録を頼んでください。`;
  }
  if (status.remaining < 0) {
    return `${status.first}から${status.last}の年度に使える${name}は${status.days}日（1日は${status.dayHours}時間）です。承認待ちも数えると足りません。`;
  }
  return undefined;
}

const failIf = (problem: string | undefined) => {
  if (problem !== undefined) throw new RequestRuleError(problem);
};

function validateLeave(dependencies: Dependencies, input: SubmitInput) {
  const leave = input.leave;
  const { leaveTypes } = dependencies.repositories.settings.get();
  if (!leave || !leaveTypes.some(({ id }) => id === leave.typeId)) {
    throw withField(
      new RequestRuleError("休暇の種類を選んでください。"),
      "leave",
    );
  }
  // 時間単位は、子の看護等休暇と介護休暇（育児・介護休業法施行規則第34条、第40条、AC-E38）と、
  // 労使協定のある会社の年次有給休暇（労働基準法第39条第4項、AC-E41）だけ
  if (leave.unit === LeaveUnit.hours) {
    const hourlyAnnual =
      leave.typeId === annualLeaveTypeId &&
      dependencies.repositories.settings.get().hourlyAnnualLeaveAgreement !==
        undefined;
    if (!isFamilyLeaveType(leave.typeId) && !hourlyAnnual) {
      throw withField(
        new RequestRuleError(
          leave.typeId === annualLeaveTypeId
            ? "年次有給休暇を時間単位で取るには、会社の労使協定が要ります。人事・労務に、会社のルールのタブで時間単位の年休の協定を入れてもらってください。"
            : "時間単位で申請できるのは、子の看護等休暇と介護休暇と、労使協定のある会社の年次有給休暇です。",
        ),
        "leave",
      );
    }
    if (!Number.isInteger(leave.hours) || (leave.hours ?? 0) < 1) {
      throw withField(
        new RequestRuleError(
          "時間単位の時間数は、1以上の整数で入れてください。",
        ),
        "leave",
      );
    }
  }
  if (leave.typeId !== annualLeaveTypeId && !isFamilyLeaveType(leave.typeId))
    return;
  const employee = dependencies.repositories.employees
    .list()
    .find(({ id }) => id === input.applicantId);
  if (!employee) throw new RequestRuleError("申請する人が見つかりません。");
  // 育児休業と介護休業の期間は働く日が無いので、年次有給休暇や子の看護等休暇、介護休暇を取る余地が無い（平3.12.20 基発712号）。AC-E37
  const absence = absenceOn(employee.absencePeriods, input.targetDate);
  if (
    absence?.kind === AbsenceKind.childcare ||
    absence?.kind === AbsenceKind.familyCare
  ) {
    throw new RequestRuleError(
      `${input.targetDate} は${describeAbsence(absence)}の期間なので、${leaveTypes.find(({ id }) => id === leave.typeId)?.name ?? "休暇"}は申請できません。休業の期間は働く日が無いため、休暇で休む日になりません。休業を早く終えて働く時は、人事・労務に期間の終わりの日を直してもらってください。`,
    );
  }
  const holidayProblem = holidayLeaveProblemOf(dependencies, input);
  if (holidayProblem !== undefined) {
    throw withField(
      new RequestRuleError(`${holidayProblem}働く日を選んでください。`),
      "targetDate",
    );
  }
  const pending = dependencies.repositories.requests
    .list()
    .filter(
      (r) =>
        r.applicantId === input.applicantId &&
        r.status === RequestStatus.pending,
    )
    .flatMap(takenLeaveOf);
  const requested = { date: input.targetDate, ...leave };
  if (isFamilyLeaveType(leave.typeId)) {
    // 時間単位は、1日の所定労働時間数に満たない範囲で取る。1日分以上は全日で申請する（施行規則第34条、第40条）。AC-E38
    const dayHours = familyLeaveDayHoursOn(
      dependencies,
      employee,
      input.targetDate,
    );
    if (leave.unit === LeaveUnit.hours && (leave.hours ?? 0) >= dayHours) {
      throw withField(
        new RequestRuleError(
          `時間単位は、1日分（${dayHours}時間）に満たない時間数で申請してください。${dayHours}時間以上は全日で申請してください。`,
        ),
        "leave",
      );
    }
    failIf(
      familyLeaveProblemOf(
        familyLeaveStatusOf(
          leave.typeId,
          familyLeaveCountOf(employee, leave.typeId),
          [...takenLeavesOf(dependencies, employee.id), ...pending, requested],
          input.targetDate,
          familyLeaveDayHoursOn(dependencies, employee, input.targetDate),
        ),
      ),
    );
    return;
  }
  const grants = annualLeaveGrantsOf(dependencies, employee, input.targetDate);
  const all = [
    ...takenLeavesOf(dependencies, employee.id),
    ...pending,
    { ...requested, ...hourlyAnnualDetailOf(dependencies, input) },
  ];
  if (leave.unit === LeaveUnit.hours) {
    // 時間単位は1日分に満たない時間数で、1年に5日分まで（第39条第4項、施行規則第24条の4）。AC-E41
    const dayHours = familyLeaveDayHoursOn(
      dependencies,
      employee,
      input.targetDate,
    );
    if ((leave.hours ?? 0) >= dayHours) {
      throw withField(
        new RequestRuleError(
          `時間単位は、1日分（${dayHours}時間）に満たない時間数で申請してください。${dayHours}時間以上は全日で申請してください。`,
        ),
        "leave",
      );
    }
    const maxHours = hourlyAnnualLeaveMaxDays * dayHours;
    const used = hourlyAnnualLeaveHoursIn(grants, all, input.targetDate);
    if (used > maxHours) {
      throw withField(
        new RequestRuleError(
          `時間単位の年次有給休暇は、1年に${hourlyAnnualLeaveMaxDays}日分（${maxHours}時間）までです。承認待ちを含めて${used - (leave.hours ?? 0)}時間を使っています。`,
        ),
        "leave",
      );
    }
  }
  const { shortage } = annualLeaveBalance(grants, all, input.targetDate);
  if (shortage > 0) {
    throw withField(
      new RequestRuleError(
        "その日に使える年次有給休暇が足りません。承認待ちの休暇も数えています。",
      ),
      "targetDate",
    );
  }
}

/** その申請で休む分。休暇はその単位、代休は全日。ほかの申請は休まない */
const restUnitOf = (r: Pick<SubmitInput, "kind" | "leave">) =>
  r.kind === RequestKind.leave
    ? (r.leave?.unit ?? LeaveUnit.full)
    : r.kind === RequestKind.compensatoryLeave
      ? LeaveUnit.full
      : undefined;

/**
 * 休日に、働く日を休むための休暇（年次有給休暇、子の看護等休暇、介護休暇）を取ろうとしているか（D-109）
 * 休みの日に取ると、休まないのに残りが減る。会社が決めた休暇は、休日を含めて数える決まりの会社もあるので見ない
 */
function holidayLeaveProblemOf(
  dependencies: Dependencies,
  input: Pick<SubmitInput, "applicantId" | "kind" | "targetDate" | "leave">,
): string | undefined {
  if (input.kind !== RequestKind.leave || input.leave === undefined) {
    return undefined;
  }
  const { typeId } = input.leave;
  if (typeId !== annualLeaveTypeId && !isFamilyLeaveType(typeId)) {
    return undefined;
  }
  const employee = dependencies.repositories.employees
    .list()
    .find(({ id }) => id === input.applicantId);
  if (
    employee === undefined ||
    !isDecidedHoliday(dependencies, employee, input.targetDate)
  ) {
    return undefined;
  }
  const { leaveTypes } = dependencies.repositories.settings.get();
  const name = leaveTypes.find(({ id }) => id === typeId)?.name ?? "休暇";
  return `${input.targetDate}は休日なので、${name}を取る日になりません。`;
}

/** 半休と時間単位を同じ日に合わせて、1日分を超えるか。1件だけの時は、時間単位の確かめ（1日分に満たない時間数）が見る */
function dayExcessProblemOf(
  dependencies: Dependencies,
  input: Pick<SubmitInput, "applicantId" | "kind" | "targetDate" | "leave">,
  sameDay: readonly AttendanceRequest[],
): string | undefined {
  const employee = dependencies.repositories.employees
    .list()
    .find(({ id }) => id === input.applicantId);
  if (employee === undefined) return undefined;
  const dayHours = familyLeaveDayHoursOn(
    dependencies,
    employee,
    input.targetDate,
  );
  const hoursOf = (r: Pick<SubmitInput, "kind" | "leave">) => {
    const unit = restUnitOf(r);
    if (unit === undefined) return 0;
    return unit === LeaveUnit.hours
      ? (r.leave?.hours ?? 0)
      : leaveDaysOf(unit) * dayHours;
  };
  const others = sameDay.reduce((sum, r) => sum + hoursOf(r), 0);
  return others > 0 && others + hoursOf(input) > dayHours
    ? `${input.targetDate}の休暇を合わせると、1日分（${dayHours}時間）を超えます。1日休む時は、承認待ちの申請を取り消して、全日で申請してください。`
    : undefined;
}

/**
 * 同じ日に、もう休暇か代休があるか。同じ日を2回休むと、年次有給休暇の残りが2日減り、年5日の数も実際より多くなる（不具合 D-107、AC-E48）
 * 申請の時は、承認待ちと承認済みの両方と比べる。承認の時は、承認済みだけと比べる（承認待ちどうしが、互いに止め合わないように）
 */
function restOverlapProblemOf(
  dependencies: Dependencies,
  input: Pick<SubmitInput, "applicantId" | "kind" | "targetDate" | "leave">,
  statuses: readonly RequestStatus[],
): string | undefined {
  const unit = restUnitOf(input);
  if (unit === undefined) return undefined;
  const sameDay = dependencies.repositories.requests
    .list()
    .filter(
      (r) =>
        r.applicantId === input.applicantId &&
        r.targetDate === input.targetDate &&
        statuses.includes(r.status),
    );
  const other = sameDay.find((r) => {
    const taken = restUnitOf(r);
    return taken !== undefined && leavesOverlap(taken, unit);
  });
  if (other === undefined) {
    return dayExcessProblemOf(dependencies, input, sameDay);
  }
  const { leaveTypes } = dependencies.repositories.settings.get();
  const typeId = other.leave?.typeId ?? annualLeaveTypeId;
  const name =
    other.kind === RequestKind.compensatoryLeave
      ? "代休"
      : `${leaveTypes.find(({ id }) => id === typeId)?.name ?? "休暇"}（${leaveUnitLabels[other.leave?.unit ?? LeaveUnit.full]}）`;
  return other.status === RequestStatus.pending
    ? `${input.targetDate}には、承認待ちの${name}の申請があります。同じ日に重ねて休めません。変える時は、先の申請を取り消してください。`
    : `${input.targetDate}には、承認された${name}があります。同じ日に重ねて休めません。`;
}

function validateSubmit(dependencies: Dependencies, input: SubmitInput) {
  failIf(
    restOverlapProblemOf(dependencies, input, [
      RequestStatus.pending,
      RequestStatus.approved,
    ]),
  );
  if (input.kind === RequestKind.holidaySwap) {
    // 休みにする日が締めた月にある時は、決まりより先に締めの理由を出す。受け入れ基準 AC-D22
    if (input.swapDate !== undefined) {
      assertNotClosed(dependencies, input.applicantId, input.swapDate);
    }
    failIf(holidaySwapProblemOf(dependencies, input));
    return;
  }
  if (input.kind === RequestKind.compensatoryLeave) {
    failIf(compensatoryLeaveProblemOf(dependencies, input));
    return;
  }
  if (input.kind === RequestKind.leave) {
    validateLeave(dependencies, input);
    return;
  }
  if (
    input.kind === RequestKind.overtime ||
    input.kind === RequestKind.holidayWork
  ) {
    const planned = input.plannedMinutes;
    if (planned === undefined || !Number.isInteger(planned) || planned <= 0) {
      throw withField(
        new RequestRuleError("予定の時間を1分以上で入れてください。"),
        "plannedMinutes",
      );
    }
    return;
  }
  if (input.kind !== RequestKind.punchCorrection) return;
  if (input.reason.trim() === "") {
    throw withField(
      new RequestRuleError("打刻修正には理由が必要です。"),
      "reason",
    );
  }
  if (!input.correctedPunch) {
    // 時刻の欄が空の時もここに来る。欄のそばに出すため、欄を付ける（AC-K73）
    throw withField(
      new RequestRuleError(
        "打刻修正には、正しい打刻の種類と、実際に働いた時刻が必要です。",
      ),
      "correctedPunch",
    );
  }
  validateCorrectedPunch(dependencies, input, input.correctedPunch);
  validateBreakEndPunch(dependencies, input, input.correctedPunch);
}

/**
 * 休憩の始まりと一緒に出す、休憩の終わりの打刻を確かめる。始まりの申請にだけ付けられ、始まりより後の時刻にする
 * 時刻の日、先の時刻、勤務の日の確かめは、始まりと同じ決まりで行う。PURE P-4、AC-D33
 */
function validateBreakEndPunch(
  dependencies: Dependencies,
  input: SubmitInput,
  start: CorrectedPunch,
) {
  const end = input.breakEndPunch;
  if (end === undefined) return;
  if (start.kind !== PunchKind.breakStart || end.kind !== PunchKind.breakEnd) {
    throw withField(
      new RequestRuleError(
        "休憩の終わりの時刻は、休憩開始を直す申請にだけ入れられます。",
      ),
      "breakEndPunch",
    );
  }
  if (!isInstantText(end.punchedAt) || end.punchedAt <= start.punchedAt) {
    throw withField(
      new RequestRuleError(
        "休憩の終わりの時刻は、休憩の始まりより後の時刻にしてください。",
      ),
      "breakEndPunch",
    );
  }
  try {
    validateCorrectedPunch(dependencies, input, end);
  } catch (error) {
    // 始まりの欄ではなく、終わりの欄のそばに出す
    throw error instanceof RequestRuleError
      ? withField(new RequestRuleError(error.message), "breakEndPunch")
      : error;
  }
}

/**
 * 打刻修正の時刻と、置き換える打刻が、対象の日のものか。まだ来ていない時刻に直していないか
 * 対象の日だけで締めを確かめるため、ほかの日の打刻を直せないようにする。要件 D-02、G-02、受け入れ基準 AC-D17
 * 先の時刻の打刻は、働いた記録にならず、今日の打刻を止める。要件 A-02、受け入れ基準 AC-D16
 * 0時を越えた勤務は、出勤した日を対象の日にして、次の日の出勤のほかの打刻も直せる（C-04、新-54、AC-C41）
 * 締めは、計算が変わる勤務の日で確かめる（assertWorkDatesNotClosed）
 */
function validateCorrectedPunch(
  dependencies: Dependencies,
  input: SubmitInput,
  corrected: CorrectedPunch,
) {
  const punchedAt = new Date(corrected.punchedAt);
  if (Number.isNaN(punchedAt.getTime())) {
    throw withField(
      new RequestRuleError("打刻修正の時刻が正しくありません。"),
      "correctedPunch",
    );
  }
  const punchedOn = toBusinessDate(punchedAt);
  const nextOfTarget = addDays(input.targetDate, 1);
  // 次の日の出勤は、次の日の勤務になるため、対象の日の打刻にはできない
  const onTargetWork = (date: string, kind: PunchKind) =>
    date === input.targetDate ||
    (date === nextOfTarget && kind !== PunchKind.clockIn);
  if (!onTargetWork(punchedOn, corrected.kind)) {
    throw withField(
      new RequestRuleError(
        `直す時刻の日（${punchedOn}）が、対象の日（${input.targetDate}）と違います。0時を越えた退勤は、出勤した日を対象の日にして「次の日の打刻」を選ぶか、その時刻の日を対象の日にしてください。`,
      ),
      "targetDate",
    );
  }
  assertNotFuture(dependencies, corrected);
  assertInTargetWork(dependencies, input, corrected);
  assertReplacesTargetWork(dependencies, input, corrected);
}

/**
 * 置き換える打刻が、対象の日の打刻か、対象の日の勤務に入る次の日の打刻か。AC-D17
 * 次の日の退勤は、次の日の勤務のものかもしれない。勤務の日を見ずに通すと、画面に出ないまま、次の日の打刻が消える（不具合 D-105）
 * 前の版で出した申請にも効くよう、承認の時にも確かめる
 */
function assertReplacesTargetWork(
  dependencies: Dependencies,
  { applicantId, targetDate }: Pick<SubmitInput, "applicantId" | "targetDate">,
  { replacesPunchId }: CorrectedPunch,
) {
  if (replacesPunchId === undefined) return;
  const originals =
    dependencies.repositories.punches.listByEmployee(applicantId);
  const replaced = originals.find(({ id }) => id === replacesPunchId);
  if (!replaced) {
    throw new RequestRuleError("置き換える打刻が見つかりません。");
  }
  const replacedOn = toBusinessDate(replaced.punchedAt);
  // 選ぶ一覧（申請の画面の「置き換える打刻」）と同じ分け方
  const inTargetWork = workDateGroupsOf(dependencies, applicantId, originals)
    .get(targetDate)
    ?.some(({ id }) => id === replacesPunchId);
  if (replacedOn !== targetDate && inTargetWork !== true) {
    throw new RequestRuleError(
      `置き換える打刻の日（${replacedOn}）が、対象の日（${targetDate}）と違います。「置き換える打刻」を選び直してください。`,
    );
  }
}

/** 直した打刻が、どの日の勤務に入るか。勤務の日の分け方（groupByWorkDate）と同じ決まりで見る。D-065 */
function workDateWith(
  dependencies: Dependencies,
  applicantId: string,
  corrected: CorrectedPunch,
) {
  const marker = "corrected-punch";
  const others = effectivePunchesOf(dependencies, applicantId).filter(
    (p) => p.id !== corrected.replacesPunchId,
  );
  const workDate = [
    ...workDateGroupsOf(dependencies, applicantId, [
      ...others,
      {
        id: marker,
        employeeId: applicantId,
        kind: corrected.kind,
        location: corrected.location,
        punchedAt: corrected.punchedAt,
      },
    ]),
  ].find(([, list]) => list.some((p) => p.id === marker))?.[0];
  return { workDate, others };
}

/**
 * 打刻修正の画面の案内。入れた時刻が対象の日か次の日かの見立てと、その打刻が入る勤務の日を返す
 * 見立ては、置き換える打刻があれば近い方の日、無ければ、対象の日のどの出勤よりも前の時刻なら次の日とする
 * 前の日の勤務がまだ退勤で終わっていなければ、その続きの打刻として、次の日と見立てない。まだ来ていない時刻も見立てない。
 * 次の日としても対象の日の勤務に入らない時（もう退勤がある時など）も次の日とし、画面と申請の確かめで知らせる。対象の日の朝の打刻として黙って残さないため。新-80、受け入れ基準 AC-C42
 */
export function correctionDayOf(
  dependencies: Dependencies,
  applicantId: string,
  targetDate: string,
  corrected: Omit<CorrectedPunch, "punchedAt"> & Readonly<{ time: string }>,
  /** 利用者が選んだ時。無ければ見立てる */
  chosen?: boolean,
): Readonly<{ nextDay: boolean; workDate: string | undefined }> {
  const { time, ...rest } = corrected;
  const on = (date: string): CorrectedPunch => ({
    ...rest,
    punchedAt: fromBusinessDateTime(`${date}T${time}`),
  });
  const same = on(targetDate);
  const next = on(addDays(targetDate, 1));
  const workDateOf = (punch: CorrectedPunch) =>
    workDateWith(dependencies, applicantId, punch).workDate;
  const guess = () => {
    if (corrected.kind === PunchKind.clockIn) return false;
    if (next.punchedAt > dependencies.now().toISOString()) return false;
    const others = effectivePunchesOf(dependencies, applicantId);
    const replaced = others.find((p) => p.id === corrected.replacesPunchId);
    if (replaced !== undefined) {
      const distance = (punch: CorrectedPunch) =>
        Math.abs(Date.parse(punch.punchedAt) - Date.parse(replaced.punchedAt));
      return distance(next) < distance(same);
    }
    const clockIns = others.filter(
      (p) =>
        p.kind === PunchKind.clockIn &&
        toBusinessDate(p.punchedAt) === targetDate,
    );
    // 同じ日に2回出勤する人の、1回目の勤務の打刻は、次の日にしない
    if (
      clockIns.length === 0 ||
      clockIns.some((p) => p.punchedAt <= same.punchedAt)
    )
      return false;
    const joined = workDateOf(same);
    return joined === targetDate || !isOpen(joined);
  };
  /** その日の勤務が、まだ退勤で終わっていないか */
  const isOpen = (workDate: string | undefined) =>
    workDateGroupsOf(
      dependencies,
      applicantId,
      effectivePunchesOf(dependencies, applicantId),
    )
      .get(workDate ?? "")
      ?.filter(
        (p) => p.kind === PunchKind.clockIn || p.kind === PunchKind.clockOut,
      )
      .map(({ punchedAt, kind }) => `${punchedAt} ${kind}`)
      .sort()
      .at(-1)
      ?.endsWith(PunchKind.clockIn) ?? false;
  const nextDay = chosen ?? guess();
  return { nextDay, workDate: workDateOf(nextDay ? next : same) };
}

/**
 * 打刻修正の対象の日に、出勤があるか。承認された打刻修正も数える。出勤の打刻修正が承認待ちの時は、そのことを返す
 * 出勤も退勤も忘れた人が、出勤の申請の後に退勤を申請する時に、出勤が無いと知らせて申請し直させないため。新-80、受け入れ基準 AC-C42
 */
export function clockInStateOf(
  dependencies: Dependencies,
  applicantId: string,
  targetDate: string,
): "punched" | "pending" | "none" {
  const isClockIn = ({ kind }: { kind: PunchKind }) =>
    kind === PunchKind.clockIn;
  const punches = workDateGroupsOf(
    dependencies,
    applicantId,
    effectivePunchesOf(dependencies, applicantId),
  ).get(targetDate);
  if (punches?.some(isClockIn)) return "punched";
  return dependencies.repositories.requests
    .list()
    .some(
      ({ applicantId: id, status, targetDate: date, correctedPunch }) =>
        id === applicantId &&
        status === RequestStatus.pending &&
        date === targetDate &&
        correctedPunch !== undefined &&
        isClockIn(correctedPunch),
    )
    ? "pending"
    : "none";
}

/** 0時をまたぐ休憩と見る長さの上限。これより長いものは、終わりの時刻の打ち間違いとして、今までどおり断る。AIの判断（新-80） */
const crossingBreakMinutes = 4 * 60;

/** 休憩の終わりが、始まりの次の日か。始まりより前の時刻で、0時をまたぐ短い休憩になる時だけ。時刻は 時:分。AC-C42 */
export function breakCrossesMidnight(start: string, end: string) {
  const minutes = (time: string) =>
    Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
  const length = minutes(end) - minutes(start);
  return length < 0 && length + 24 * 60 <= crossingBreakMinutes;
}

/**
 * 次の日の時刻の打刻が、対象の日の勤務に入るかを確かめる。勤務は直前の出勤の日に付くため（groupByWorkDate）、
 * 次の日にも出勤があり、その後の時刻なら、次の日の勤務に入ってしまう。申請と承認の画面で対象の日の直しに見えないよう断る
 * 新-54、受け入れ基準 AC-C41
 */
function assertInTargetWork(
  dependencies: Dependencies,
  request: Pick<SubmitInput, "applicantId" | "targetDate">,
  corrected: CorrectedPunch,
) {
  if (toBusinessDate(corrected.punchedAt) === request.targetDate) return;
  const { workDate, others } = workDateWith(
    dependencies,
    request.applicantId,
    corrected,
  );
  if (workDate !== request.targetDate) {
    const lastClockIn = others
      .filter(
        (p) =>
          p.kind === PunchKind.clockIn && p.punchedAt <= corrected.punchedAt,
      )
      .map((p) => p.punchedAt)
      .sort()
      .at(-1);
    const reason =
      lastClockIn === undefined
        ? "対象の日の出勤より前"
        : toBusinessDate(lastClockIn) === request.targetDate
          ? `${request.targetDate}の勤務が退勤で終わった後`
          : `${toBusinessDate(lastClockIn)}の出勤の後`;
    throw withField(
      new RequestRuleError(
        `次の日の${toBusinessTime(corrected.punchedAt)}の打刻は、${reason}になるため、${request.targetDate}の勤務に入りません。その時刻の日を対象の日にして申請するか、退勤を直す時は今の退勤を置き換えてください。`,
      ),
      "correctedPunch",
    );
  }
}

/**
 * 勤務の日ごとに、計算に使うもの（働いた区間、休憩の区間、退勤で終わっているか、最後の出勤）を比べられる文字にする
 * 退勤の後に続くだけの打刻は計算を変えないので、比べない
 */
function workByDate(
  dependencies: Dependencies,
  employeeId: string,
  punches: ReturnType<typeof effectivePunches>,
) {
  return new Map(
    [...workDateGroupsOf(dependencies, employeeId, punches)].map(
      ([date, list]) => [
        date,
        JSON.stringify({
          ...splitIntervals(list),
          endsWithClockOut: list.at(-1)?.kind === PunchKind.clockOut,
          lastClockIn: list.findLast((p) => p.kind === PunchKind.clockIn)
            ?.punchedAt,
        }),
      ],
    ),
  );
}

/** 打刻修正が承認された時に、計算が変わる勤務の日 */
function changedWorkDatesOf(
  dependencies: Dependencies,
  request: Pick<
    AttendanceRequest,
    "id" | "applicantId" | "correctedPunch" | "breakEndPunch"
  >,
) {
  const { punches, requests } = dependencies.repositories;
  const original = punches.listByEmployee(request.applicantId);
  const others = requests.list().filter(({ id }) => id !== request.id);
  const before = workByDate(
    dependencies,
    request.applicantId,
    effectivePunches(request.applicantId, original, others),
  );
  const after = workByDate(
    dependencies,
    request.applicantId,
    effectivePunches(request.applicantId, original, [
      ...others,
      {
        ...request,
        kind: RequestKind.punchCorrection,
        targetDate: "",
        reason: "",
        status: RequestStatus.approved,
        requestedAt: "",
        deciderId: undefined,
        decidedAt: undefined,
        decisionComment: "",
      },
    ]),
  );
  return [...new Set([...before.keys(), ...after.keys()])]
    .filter((date) => before.get(date) !== after.get(date))
    .sort();
}

/**
 * 打刻修正が承認された時に、計算が変わる勤務の日が締めた月に入れば断る
 * 日をまたぐ勤務の退勤は、時刻の日を対象の日にするが、勤務は出勤した日に付く。出勤した日が締めた月なら、締めた月の記録が変わる
 * 要件 G-02、受け入れ基準 AC-D17、法令と機能の対応表の L-21
 */
function assertWorkDatesNotClosed(
  dependencies: Dependencies,
  request: Pick<
    AttendanceRequest,
    "id" | "applicantId" | "correctedPunch" | "breakEndPunch"
  >,
) {
  const changed = changedWorkDatesOf(dependencies, request);
  const closed = changed.find((date) =>
    isClosedOn(dependencies, request.applicantId, date),
  );
  if (closed !== undefined) {
    throw new RequestRuleError(
      `この打刻修正は${closed}の勤務を変えます。${closed}は締めた月に入るので、直せません。人事・労務に締めの解除を頼んでください。`,
    );
  }
  return changed;
}

/**
 * この人の承認が、2段の承認の1段目か。1段目では申請は承認待ちのまま2段目に回り、勤務は変わらない。要件 D-07、AC-D29
 */
export function isFirstOfTwoSteps(
  dependencies: Dependencies,
  request: AttendanceRequest,
  deciderId: EmployeeId,
) {
  const { repositories } = dependencies;
  const twoStep = repositories.settings.get().twoStepApprovalKinds ?? [];
  return (
    request.firstDeciderId === undefined &&
    twoStep.includes(request.kind) &&
    secondApproverIdsFor(
      request,
      deciderId,
      repositories.employees.list(),
      toBusinessDate(dependencies.now()),
    ).length > 0
  );
}

/**
 * 申請が承認されると、本人の確定か上長の承認が外れて未確定に戻る月。承認する前に知らせる（新-71、AC-G20）
 * 承認の時に勤務が変わる日（decideRequest の changedDates）と同じ日で数える
 */
export function monthsReopenedByApproval(
  dependencies: Dependencies,
  request: AttendanceRequest,
) {
  const dates = [
    request.targetDate,
    ...(request.swapDate === undefined ? [] : [request.swapDate]),
    ...(request.correctedPunch === undefined
      ? []
      : changedWorkDatesOf(dependencies, request)),
  ];
  const { closingDay } = dependencies.repositories.settings.get();
  return [...new Set(dates.map((date) => monthOfDate(date, closingDay)))]
    .toSorted()
    .flatMap((month) => {
      const stage = closeStageOf(dependencies, request.applicantId, month);
      return stage === CloseStage.confirmed || stage === CloseStage.approved
        ? [{ month, stage }]
        : [];
    });
}

/** まだ来ていない時刻への打刻修正を断る。受け入れ基準 AC-D16 */
function assertNotFuture(
  dependencies: Dependencies,
  corrected: CorrectedPunch,
) {
  if (new Date(corrected.punchedAt) > dependencies.now()) {
    throw withField(
      new RequestRuleError(
        "まだ来ていない時刻には、打刻を直せません。その時刻が過ぎてから申請してください。",
      ),
      "correctedPunch",
    );
  }
}

/** 監査ログに残す、申請の中身 */
/**
 * 監査ログに残す申請の中身。時刻は業務日付と時刻で、休暇の種類は名前で、元の休日出勤はその日付で出す。
 * 英語の値や内部の番号を出さない（D-060、D-034 と同じ形）
 */
function describeRequest(
  dependencies: Dependencies,
  request: AttendanceRequest,
) {
  const parts = [requestKindLabels[request.kind], request.targetDate];
  if (request.timing !== undefined) {
    parts.push(requestTimingLabels[request.timing]);
  }
  if (request.correctedPunch) {
    parts.push(
      punchKindLabels[request.correctedPunch.kind],
      instantText(request.correctedPunch.punchedAt),
    );
  }
  if (request.breakEndPunch) {
    parts.push(
      punchKindLabels[request.breakEndPunch.kind],
      instantText(request.breakEndPunch.punchedAt),
    );
  }
  if (request.plannedMinutes !== undefined) {
    parts.push(`予定${request.plannedMinutes}分`);
  }
  if (request.leave) {
    const { leaveTypes } = dependencies.repositories.settings.get();
    const typeId = request.leave.typeId;
    parts.push(
      leaveTypes.find(({ id }) => id === typeId)?.name ?? typeId,
      leaveTextOn(
        dependencies,
        request.applicantId,
        request.targetDate,
        request.leave,
      ),
    );
  }
  if (request.swapDate) parts.push(`休みにする日${request.swapDate}`);
  if (request.sourceRequestId) {
    const sourceId = request.sourceRequestId;
    const source = dependencies.repositories.requests
      .list()
      .find(({ id }) => id === sourceId);
    parts.push(`元の休日出勤${source?.targetDate ?? sourceId}`);
  }
  if (request.proxyId) parts.push(`代わりに申請${request.proxyId}`);
  if (request.resubmitsId)
    parts.push(`差し戻された申請${request.resubmitsId}の出し直し`);
  return parts.join(" ");
}

/** 退職日より後の日は、働く日でも休む日でもないので申請できない */
function assertBeforeRetirement(
  dependencies: Dependencies,
  input: SubmitInput,
) {
  const retireDate = dependencies.repositories.employees
    .list()
    .find(({ id }) => id === input.applicantId)?.retireDate;
  if (retireDate !== undefined && input.targetDate > retireDate) {
    throw withField(
      new RequestRuleError(
        `退職日（${retireDate}）より後の日は申請できません。`,
      ),
      "targetDate",
    );
  }
}

/**
 * 残業と休日出勤の申請が事前か事後か。申請の時に、対象の日の退勤の打刻がもうあれば事後、対象の日より後の日の申請も事後、それ以外は事前
 * 夜勤のように日をまたぐ勤務は、出勤の打刻の日を対象の日とみなす。打刻修正が承認された後の打刻で見る。要件 D-12、AC-D25（AIの判断）
 */
function timingAtSubmit(
  dependencies: Dependencies,
  input: SubmitInput,
): RequestTiming | undefined {
  if (!timedRequestKinds.includes(input.kind)) return undefined;
  const now = dependencies.now();
  if (toBusinessDate(now.toISOString()) > input.targetDate) {
    return RequestTiming.after;
  }
  const { punches, requests } = dependencies.repositories;
  const worked = workDateGroupsOf(
    dependencies,
    input.applicantId,
    effectivePunches(
      input.applicantId,
      punches.listByEmployee(input.applicantId),
      requests.list(),
    ),
  ).get(input.targetDate);
  return worked?.some(
    (punch) =>
      punch.kind === PunchKind.clockOut && new Date(punch.punchedAt) <= now,
  )
    ? RequestTiming.after
    : RequestTiming.before;
}

/**
 * 時間単位の年次有給休暇の申請に、1日分の時間数を付ける。残りから引く日数の元にする（申請の日の所定から出す）
 * ほかの申請には何も付けない。AC-E41
 */
function hourlyAnnualDetailOf(
  dependencies: Dependencies,
  input: SubmitInput,
): { dayHours?: number } {
  if (
    input.leave?.typeId !== annualLeaveTypeId ||
    input.leave.unit !== LeaveUnit.hours
  ) {
    return {};
  }
  const employee = dependencies.repositories.employees
    .list()
    .find(({ id }) => id === input.applicantId);
  return employee === undefined
    ? {}
    : {
        dayHours: familyLeaveDayHoursOn(
          dependencies,
          employee,
          input.targetDate,
        ),
      };
}

/** 申請の中身を、比べられる文字にする。理由と、代わりに申請した人は入れない */
const contentOf = (
  r: Omit<SubmitInput, "applicantId" | "reason" | "proxyId">,
) =>
  JSON.stringify([
    r.kind,
    r.targetDate,
    r.plannedMinutes,
    r.swapDate,
    r.sourceRequestId,
    [r.leave?.typeId, r.leave?.unit, r.leave?.hours],
    ...[r.correctedPunch, r.breakEndPunch].map((p) => [
      p?.kind,
      p?.punchedAt,
      p?.location,
      p?.replacesPunchId,
    ]),
  ]);

/**
 * 承認待ちの申請と同じ中身の申請を断る。続けて押したり、送れたか分からずに押し直したりして、同じ申請が何件も承認する人に届かないように（不具合 D-106、AC-D39）
 * 違う理由を書いた時は通す。朝と夜に同じ長さの残業をする時など、別の申請のことがあるため
 */
function assertNotSubmittedTwice(
  dependencies: Dependencies,
  input: SubmitInput,
) {
  const content = contentOf(input);
  const reason = input.reason.trim();
  const twice = dependencies.repositories.requests
    .list()
    .some(
      (r) =>
        r.applicantId === input.applicantId &&
        r.status === RequestStatus.pending &&
        (reason === "" || r.reason.trim() === reason) &&
        contentOf(r) === content,
    );
  if (twice) {
    throw new RequestRuleError(
      "同じ中身の申請が、もう承認待ちにあります。別の申請なら、違いが分かる理由を書いてください。",
    );
  }
}

export function submitRequest(dependencies: Dependencies, input: SubmitInput) {
  const proxyId =
    input.proxyId === undefined || input.proxyId === input.applicantId
      ? undefined
      : input.proxyId;
  if (
    proxyId !== undefined &&
    !canSubmitFor(dependencies, proxyId, input.applicantId)
  ) {
    throw new RequestRuleError(
      "代わりに申請できるのは、その人の承認者と人事・労務だけです。",
    );
  }
  // 無い日付（年が5桁以上など）を受け付けない。不具合 D-052、AC-D30
  if (!isDateText(input.targetDate)) {
    throw withField(
      new RequestRuleError("日付は、年-月-日の正しい日付で入れてください。"),
      "targetDate",
    );
  }
  if (input.swapDate && !isDateText(input.swapDate)) {
    throw withField(
      new RequestRuleError(
        "振り替える日は、年-月-日の正しい日付で入れてください。",
      ),
      "swapDate",
    );
  }
  if (
    input.correctedPunch !== undefined &&
    !isInstantText(input.correctedPunch.punchedAt)
  ) {
    throw withField(
      new RequestRuleError("直す時刻は、正しい日付と時刻で入れてください。"),
      "correctedPunch",
    );
  }
  assertNotRetired(dependencies, input.applicantId, "申請");
  assertBeforeRetirement(dependencies, input);
  assertNotSubmittedTwice(dependencies, input);
  validateSubmit(dependencies, input);
  assertNotClosed(dependencies, input.applicantId, input.targetDate);
  if (input.correctedPunch) {
    // まだ番号の無い申請なので、ほかの申請と重ならない仮の番号で確かめる
    assertWorkDatesNotClosed(dependencies, { ...input, id: "" });
  }
  const timing = timingAtSubmit(dependencies, input);
  const { proxyId: _given, resubmitsId: _original, ...rest } = input;
  const original = dependencies.repositories.requests
    .list()
    .find(
      (r) =>
        r.id === input.resubmitsId &&
        r.applicantId === input.applicantId &&
        r.status === RequestStatus.returned,
    );
  const hourlyAnnual = hourlyAnnualDetailOf(dependencies, input);
  const request: AttendanceRequest = {
    ...rest,
    ...(rest.leave === undefined || hourlyAnnual.dayHours === undefined
      ? {}
      : { leave: { ...rest.leave, ...hourlyAnnual } }),
    ...(proxyId === undefined ? {} : { proxyId }),
    ...(original === undefined ? {} : { resubmitsId: original.id }),
    ...(timing === undefined ? {} : { timing }),
    id: dependencies.createId(),
    status: RequestStatus.pending,
    requestedAt: dependencies.now().toISOString(),
    deciderId: undefined,
    decidedAt: undefined,
    decisionComment: "",
  };
  dependencies.repositories.requests.save(request);
  recordAudit(dependencies, {
    actorId: proxyId ?? input.applicantId,
    action: "request.submit",
    targetId: request.id,
    detail: `${requestKindLabels[input.kind]} ${input.targetDate} ${input.reason}${proxyId === undefined ? "" : `（${input.applicantId}の代わりに申請）`}`,
    after: describeRequest(dependencies, request),
    reason: input.reason,
  });
  return request;
}

function findPending(dependencies: Dependencies, requestId: string) {
  const request = dependencies.repositories.requests
    .list()
    .find(({ id }) => id === requestId);
  if (request?.status !== RequestStatus.pending) {
    throw new RequestRuleError("承認待ちの申請ではありません。");
  }
  return request;
}

export function withdrawRequest(
  dependencies: Dependencies,
  requestId: string,
  actorId: EmployeeId,
) {
  actorOf(dependencies, actorId, "申請を取り消し");
  const request = findPending(dependencies, requestId);
  if (request.applicantId !== actorId) {
    throw new RequestRuleError("取り消せるのは申請した本人だけです。");
  }
  dependencies.repositories.requests.save({
    ...request,
    status: RequestStatus.withdrawn,
  });
  recordAudit(dependencies, {
    actorId,
    action: "request.withdraw",
    targetId: requestId,
    detail: "",
    before: requestStatusLabels.pending,
    after: requestStatusLabels.withdrawn,
  });
}

/** 休暇、振替、代休を承認できるか。受け入れ基準 AC-D10、AC-D12、AC-D20、AC-D22、AC-E48 */
function assertApprovable(
  dependencies: Dependencies,
  request: AttendanceRequest,
) {
  failIf(restOverlapProblemOf(dependencies, request, [RequestStatus.approved]));
  const holidayProblem = holidayLeaveProblemOf(dependencies, request);
  if (holidayProblem !== undefined) {
    throw new RequestRuleError(
      `${holidayProblem}承認すると、休まないのに残りが減ります。差し戻して、本人に働く日で出し直してもらってください。`,
    );
  }
  if (request.kind === RequestKind.holidaySwap) {
    if (request.swapDate !== undefined) {
      assertNotClosed(dependencies, request.applicantId, request.swapDate);
    }
    failIf(holidaySwapApprovalProblemOf(dependencies, request));
  }
  if (request.kind === RequestKind.compensatoryLeave) {
    failIf(compensatoryLeaveProblemOf(dependencies, request, request.id));
  }
}

export type Decision =
  typeof RequestStatus.approved | typeof RequestStatus.returned;

export type DecideInput = Readonly<{
  requestId: string;
  deciderId: EmployeeId;
  decision: Decision;
  comment: string;
}>;

/** 決めた結果。1段目の承認なら、承認待ちのまま2段目に回った。要件 D-07 */
export const DecideResult = {
  decided: "decided",
  firstApproved: "firstApproved",
} as const;
export type DecideResult = (typeof DecideResult)[keyof typeof DecideResult];

export function decideRequest(
  dependencies: Dependencies,
  input: DecideInput,
): DecideResult {
  const { repositories } = dependencies;
  // 退職した上長や、見つからない人は承認も差し戻しもできない。要件 J-01、H-01
  actorOf(dependencies, input.deciderId, "承認や差し戻しを");
  const request = findPending(dependencies, input.requestId);
  const today = toBusinessDate(dependencies.now());
  if (
    !canDecide(request, input.deciderId, repositories.employees.list(), today)
  ) {
    throw new RequestRuleError(
      "この申請を承認できるのは、直属の上長か代理承認者です。上長も代理承認者もいない人の申請は、人事・労務かシステム管理者が承認します。",
    );
  }
  // 代理承認者として決めたなら、代理した上長。2段目は、上長の上長の代理を見る。D-053
  const employeesNow = repositories.employees.list();
  const managerId = employeesNow.find(
    ({ id }) => id === request.applicantId,
  )?.managerId;
  // 2段目の決定では、上長の上長の代理だけを見る。同じ人が上長と上長の上長の両方の代理の時に、上長の代理と誤らないため
  const onBehalfOf =
    request.firstDeciderId !== undefined
      ? managerId === undefined
        ? undefined
        : delegatedManagerIdOf(managerId, input.deciderId, employeesNow, today)
      : delegatedManagerIdOf(
          request.applicantId,
          input.deciderId,
          employeesNow,
          today,
        );
  const decisionReason = [
    input.comment.trim(),
    onBehalfText(
      onBehalfOf,
      input.decision === RequestStatus.returned ? "差し戻し" : "承認",
    ),
  ]
    .filter((text) => text !== "")
    .join("。");
  if (
    input.decision === RequestStatus.returned &&
    input.comment.trim() === ""
  ) {
    throw withField(
      new RequestRuleError("差し戻す時は、本人に伝えることを書いてください。"),
      "comment",
    );
  }
  // 承認で勤務が変わる日。確定や承認をした月なら、未確定に戻す。D-047
  const changedDates: string[] = [];
  if (input.decision === RequestStatus.approved) {
    assertNotClosed(dependencies, request.applicantId, request.targetDate);
    changedDates.push(request.targetDate);
    if (request.swapDate !== undefined) changedDates.push(request.swapDate);
    if (request.correctedPunch) {
      for (const punch of [request.correctedPunch, request.breakEndPunch]) {
        if (punch === undefined) continue;
        assertNotFuture(dependencies, punch);
        // 申請の後に次の日の出勤が入ると、打刻が次の日の勤務に入る。承認の時にも確かめる（AC-C41）
        assertInTargetWork(dependencies, request, punch);
        assertReplacesTargetWork(dependencies, request, punch);
      }
      changedDates.push(...assertWorkDatesNotClosed(dependencies, request));
    }
    assertApprovable(dependencies, request);
    // 2段の承認にする種類で、1段目の承認なら、承認待ちのまま2段目に回す。要件 D-07、AC-D29
    if (isFirstOfTwoSteps(dependencies, request, input.deciderId)) {
      repositories.requests.save({
        ...request,
        firstDeciderId: input.deciderId,
        firstDecidedAt: dependencies.now().toISOString(),
      });
      recordAudit(dependencies, {
        actorId: input.deciderId,
        action: "request.firstApproved",
        targetId: request.id,
        detail: input.comment,
        before: `${describeRequest(dependencies, request)} ${requestStatusLabels.pending}`,
        after: "1段目の承認（2段目の承認待ち）",
        reason: decisionReason,
      });
      return DecideResult.firstApproved;
    }
  }
  repositories.requests.save({
    ...request,
    status: input.decision,
    deciderId: input.deciderId,
    decidedAt: dependencies.now().toISOString(),
    decisionComment: input.comment,
    ...(onBehalfOf === undefined ? {} : { deciderOnBehalfOf: onBehalfOf }),
  });
  reopenChangedMonths(
    dependencies,
    input.deciderId,
    request.applicantId,
    changedDates,
  );
  recordAudit(dependencies, {
    actorId: input.deciderId,
    action: `request.${input.decision}`,
    targetId: request.id,
    detail: input.comment,
    before: `${describeRequest(dependencies, request)} ${requestStatusLabels.pending}`,
    after: requestStatusLabels[input.decision],
    reason: decisionReason,
  });
  return DecideResult.decided;
}

/**
 * 選んだ申請をまとめて承認する。要件 D-10、受け入れ基準 AC-D13
 * 1件ずつ承認と同じ確かめをして承認し、監査ログも1件ずつ残す。前の承認が後の申請の確かめに効くので、順に確かめる
 * 1件でも承認できなければ誤りを投げ、呼ぶ側の書き込みのまとめ（transaction）で、どれも承認しない
 * 差し戻しは理由が要るので、まとめてはできない（D-05）
 */
export function approveRequests(
  dependencies: Dependencies,
  deciderId: EmployeeId,
  requestIds: readonly string[],
) {
  const ids = [...new Set(requestIds)];
  if (ids.length === 0) {
    throw new RequestRuleError("まとめて承認する申請を選んでください。");
  }
  // 2段の承認の1段目だけが済んだ数。要件 D-07
  let firstApproved = 0;
  for (const requestId of ids) {
    const { repositories } = dependencies;
    const request = repositories.requests
      .list()
      .find(({ id }) => id === requestId);
    try {
      const result = decideRequest(dependencies, {
        requestId,
        deciderId,
        decision: RequestStatus.approved,
        comment: "",
      });
      if (result === DecideResult.firstApproved) firstApproved += 1;
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      const what =
        request === undefined
          ? "選んだ申請"
          : `${repositories.employees.list().find(({ id }) => id === request.applicantId)?.name ?? request.applicantId}さんの${describeRequest(dependencies, request)}`;
      throw new RequestRuleError(
        `${what}は承認できないので、どれも承認していません。理由：${error.message}`,
      );
    }
  }
  return { count: ids.length, firstApproved };
}
