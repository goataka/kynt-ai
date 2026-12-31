import { toBusinessDate } from "../domain/business-date";
import {
  DayType,
  dayTypeLabels,
  calendarFor,
  dayTypeOf,
} from "../domain/calendar";
import { closingPeriodOf, monthOfDate } from "../domain/closing";
import {
  workStyleIdOn,
  type Employee,
  type EmployeeId,
} from "../domain/employee";
import {
  RequestKind,
  RequestStatus,
  type AttendanceRequest,
} from "../domain/request";
import {
  compensatoryLeaveFor,
  holidaySwapsOf,
  personalDayTypeOf,
  swapOn,
  weekWithoutHoliday,
  type HolidaySwap,
} from "../domain/substitute-holiday";
import { isFamilyLeaveType } from "../domain/family-leave";
import { annualLeaveTypeId, LeaveUnit } from "../domain/leave";
import { variableDayTypeOf } from "../domain/shift";
import { isVariableKind } from "../domain/work-style";
import { usableAssignmentsOf } from "./shift-assignments";
import type { Dependencies } from "./dependencies";

/**
 * 振替休日と代休の申請の決まり。要件 D-09、受け入れ基準 AC-D08 から AC-D12、AC-D20 から AC-D22、AC-B27
 * 決まりに合わない時は、画面に出す理由を返す
 */

const requestsOf = (dependencies: Dependencies, employeeId: EmployeeId) =>
  dependencies.repositories.requests
    .list()
    .filter((r) => r.applicantId === employeeId);

export type ScheduleOptions = Readonly<{
  /** 勤務表は、計算するその人で見る。無ければ登録された人 */
  employee?: Employee | undefined;
  /** 割り当てがあるか。シフトの画面では、保存する前の選んでいる割り当てで見る */
  assignedOf?: ((date: string) => boolean) | undefined;
}>;

/**
 * その人の、振替の前の日の区分。要件 B-07、D-09
 * 1か月単位の変形の人は、会社の暦にシフトの割り当てを重ねる（variableDayTypeOf）。ほかの人は会社の暦のまま
 * 勤務形態は、その日を含む締めの期間の初日のもの（勤務形態の変更は期間の初日から）
 */
function scheduleDayTypeFor(
  dependencies: Dependencies,
  employeeId: EmployeeId,
  { employee: given, assignedOf }: ScheduleOptions,
) {
  const { repositories } = dependencies;
  const { calendar: company, closingDay } = repositories.settings.get();
  const employee =
    given ?? repositories.employees.list().find(({ id }) => id === employeeId);
  // 人ごとの休日の曜日があれば、会社の曜日の決まりの代わりに使う。要件 F-11、AC-C29
  const calendar = calendarFor(company, employee?.holidayWeekdays);
  const calendarDayTypeOf = (date: string) => dayTypeOf(date, calendar);
  if (employee === undefined) return calendarDayTypeOf;
  const variableStyles = new Map(
    repositories.workStyles
      .list()
      .filter(({ kind }) => isVariableKind(kind))
      .map((style) => [style.id, style]),
  );
  const assignments = new Map(
    usableAssignmentsOf(dependencies, employee).map(({ date, patternId }) => [
      date,
      patternId,
    ]),
  );
  return (date: string) => {
    const { first } = closingPeriodOf(
      monthOfDate(date, closingDay),
      closingDay,
    );
    const style = variableStyles.get(workStyleIdOn(employee, first));
    if (style === undefined) return calendarDayTypeOf(date);
    // 割り当ては、勤務形態にある勤務パターンのものだけ数える（勤務表の所定と同じ）
    const isAssigned =
      assignedOf ??
      ((d: string) =>
        (style.patterns ?? []).some(({ id }) => id === assignments.get(d)));
    return variableDayTypeOf(calendarDayTypeOf, isAssigned)(date);
  };
}

/**
 * その人の日の区分。振替の前の区分（scheduleDayTypeFor）に、承認された振替（と、確かめる振替 extra）を重ねる
 * 振替の判定と勤務表の計算で同じ区分を使う。要件 B-07、D-09、AC-B27
 */
export function personalDayTypeFor(
  dependencies: Dependencies,
  employeeId: EmployeeId,
  extra: readonly HolidaySwap[] = [],
  options: ScheduleOptions = {},
) {
  return personalDayTypeOf(
    scheduleDayTypeFor(dependencies, employeeId, options),
    [...holidaySwapsOf(requestsOf(dependencies, employeeId)), ...extra],
  );
}

const isDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);

const lateSwapMessage = (holiday: string) =>
  `振り替える休日（${holiday}）の当日か後には、振替を申請できません。振替は休日の前に決めます。休日に働いた分は、休日出勤を申請してから、代休を申請してください。`;

/** 振り替えた後、どちらの週にも休日が1日以上残るか。労働基準法第35条、受け入れ基準 AC-D20 */
function weekProblemOf(
  dependencies: Dependencies,
  employeeId: EmployeeId,
  swap: HolidaySwap,
) {
  const after = personalDayTypeFor(dependencies, employeeId, [swap]);
  const week = [swap.holiday, swap.workday]
    .map((date) => weekWithoutHoliday(date, after))
    .find((first) => first !== undefined);
  return week === undefined
    ? undefined
    : `振り替えると、${week}から始まる週に休日が1日も無くなります。毎週少なくとも1回の休日が要ります（労働基準法第35条）。`;
}

/** 働く日に取る休み（年次有給休暇、子の看護等休暇、介護休暇、代休）の申請か。種類の無い古い休暇は、年次有給休暇として見る（takenLeaveOf と同じ） */
export const isWorkdayRest = ({
  kind,
  leave,
}: Pick<AttendanceRequest, "kind" | "leave">) => {
  if (kind === RequestKind.compensatoryLeave) return true;
  if (kind !== RequestKind.leave) return false;
  const typeId = leave?.typeId ?? annualLeaveTypeId;
  return typeId === annualLeaveTypeId || isFamilyLeaveType(typeId);
};

/**
 * 承認された全日の休みの日に働いたか。不具合 D-111、AC-E51
 * 半休と時間単位の日は、残りの時間に働くので見ない。退勤の打刻が無い日は、打刻漏れの印が出るので見ない
 */
export const workedFullRestOn = (
  day: Readonly<{ date: string; actualMinutes: number }>,
  requests: readonly AttendanceRequest[],
) =>
  day.actualMinutes > 0 &&
  requests.some(
    (r) =>
      r.targetDate === day.date &&
      r.status === RequestStatus.approved &&
      isWorkdayRest(r) &&
      (r.leave?.unit ?? LeaveUnit.full) === LeaveUnit.full,
  );

/**
 * 休みにする日にある、働く日に取る休みの申請
 * 後から休日にすると、休みの日に休暇を使ったことになり、残りが減ったままになる（D-109）
 */
const restOnWorkdayOf = (
  requests: readonly AttendanceRequest[],
  workday: string,
  statuses: readonly RequestStatus[],
) =>
  requests.find(
    (r) =>
      r.targetDate === workday &&
      statuses.includes(r.status) &&
      isWorkdayRest(r),
  );

export const restLabelOf = (
  dependencies: Dependencies,
  rest: AttendanceRequest,
) =>
  rest.kind === RequestKind.compensatoryLeave
    ? "代休"
    : (dependencies.repositories.settings
        .get()
        .leaveTypes.find(
          ({ id }) => id === (rest.leave?.typeId ?? annualLeaveTypeId),
        )?.name ?? "休暇");

export type HolidaySwapInput = Readonly<{
  applicantId: EmployeeId;
  targetDate: string;
  swapDate?: string | undefined;
}>;

/** 振替の申請の決まり。受け入れ基準 AC-D10、AC-D20 */
export function holidaySwapProblemOf(
  dependencies: Dependencies,
  input: HolidaySwapInput,
): string | undefined {
  const { applicantId, targetDate: holiday, swapDate: workday } = input;
  if (workday === undefined || !isDate(workday)) {
    return "休みにする出勤日を入れてください。";
  }
  if (holiday <= toBusinessDate(dependencies.now())) {
    return lateSwapMessage(holiday);
  }
  const before = personalDayTypeFor(dependencies, applicantId);
  if (before(holiday) === DayType.workday) {
    return `${holiday}は休日ではありません。振替は、休日と出勤日を入れ替えます。対象の日に休日を選んでください。`;
  }
  if (before(workday) !== DayType.workday) {
    return `${workday}は出勤日ではありません。休みにする日には出勤日を選んでください。`;
  }
  const requests = requestsOf(dependencies, applicantId);
  const taken = [holiday, workday].find((d) => swapOn(d, requests));
  if (taken !== undefined) {
    return `${taken}は、ほかの振替の申請に入っています。`;
  }
  const rest = restOnWorkdayOf(requests, workday, [
    RequestStatus.pending,
    RequestStatus.approved,
  ]);
  if (rest !== undefined) {
    const state =
      rest.status === RequestStatus.pending ? "承認待ちの" : "承認された";
    return `${workday}には${state}${restLabelOf(dependencies, rest)}があります。休みにする日には、休暇の無い出勤日を選んでください。`;
  }
  return weekProblemOf(dependencies, applicantId, {
    holiday,
    workday,
  });
}

/**
 * 休みにする日が今日か過ぎた日の時に、振替の申請の画面に出す説明。そうした日も選べる（オーナーの答え 2026-12-14）
 * 承認されると、その日は元の休日の区分になり、その日に働いた時間は休日の労働として数える
 * 元の休日が法定休日なら法定休日の労働（労働基準法第35条、昭23.4.19 基収1397号）。受け入れ基準 AC-D23
 */
export function pastSwapDayNoteOf(
  dependencies: Dependencies,
  input: HolidaySwapInput,
): string | undefined {
  const { applicantId, targetDate: holiday, swapDate: workday } = input;
  if (workday === undefined || !isDate(workday)) return undefined;
  if (workday > toBusinessDate(dependencies.now())) return undefined;
  const holidayType = personalDayTypeFor(dependencies, applicantId)(holiday);
  const label =
    holidayType === DayType.workday ? "休日" : dayTypeLabels[holidayType];
  return `休みにする日（${workday}）は今日か過ぎた日です。承認されると、この日は${label}になり、この日に働いた時間は${label}の労働として数えます。`;
}

/** 振替を承認できるか。元の休日の0時より前でないと効かない。受け入れ基準 AC-D10、AC-D20 */
export function holidaySwapApprovalProblemOf(
  dependencies: Dependencies,
  request: AttendanceRequest,
): string | undefined {
  if (request.targetDate <= toBusinessDate(dependencies.now())) {
    return `振り替える休日（${request.targetDate}）の0時を過ぎたので、振替を承認できません。差し戻して、休日に働いた分は休日出勤と代休で申請してもらってください。`;
  }
  if (request.swapDate === undefined) {
    return "休みにする出勤日がありません。";
  }
  const rest = restOnWorkdayOf(
    requestsOf(dependencies, request.applicantId),
    request.swapDate,
    [RequestStatus.approved],
  );
  if (rest !== undefined) {
    return `休みにする日（${request.swapDate}）には、承認された${restLabelOf(dependencies, rest)}があります。差し戻して、休暇の無い出勤日で出し直してもらってください。`;
  }
  return weekProblemOf(dependencies, request.applicantId, {
    holiday: request.targetDate,
    workday: request.swapDate,
  });
}

export type CompensatoryLeaveInput = Readonly<{
  applicantId: EmployeeId;
  targetDate: string;
  sourceRequestId?: string | undefined;
}>;

/**
 * 代休の申請と承認の決まり。元になる承認された休日出勤1件に、代休は1日まで。受け入れ基準 AC-D11、AC-D12
 * selfId は承認する時の、その代休の申請
 */
export function compensatoryLeaveProblemOf(
  dependencies: Dependencies,
  input: CompensatoryLeaveInput,
  selfId?: string,
): string | undefined {
  const requests = requestsOf(dependencies, input.applicantId);
  const source = requests.find(({ id }) => id === input.sourceRequestId);
  if (
    source?.kind !== RequestKind.holidayWork ||
    source.status !== RequestStatus.approved
  ) {
    return "代休の元になる、承認された休日出勤の申請を選んでください。代休は、休日に働いた分の代わりに休む日です。";
  }
  const used = compensatoryLeaveFor(source.id, requests);
  if (used !== undefined && used.id !== selfId) {
    return `${source.targetDate}の休日出勤には、もう代休（${used.targetDate}）があります。代休は休日出勤1件に1日までです。`;
  }
  const typeOf = personalDayTypeFor(dependencies, input.applicantId);
  if (typeOf(input.targetDate) !== DayType.workday) {
    return `${input.targetDate}は出勤日ではありません。代休は出勤日に取ります。`;
  }
  return undefined;
}
