import { absenceOn } from "../domain/absence";
import { toBusinessDate } from "../domain/business-date";
import { DayType } from "../domain/calendar";
import { monthOfDate } from "../domain/closing";
import { hasRetiredBy, type Employee } from "../domain/employee";
import {
  RequestKind,
  RequestStatus,
  type AttendanceRequest,
} from "../domain/request";
import type { ShiftAssignment } from "../domain/shift";
import { annualLeaveTypeId, LeaveUnit } from "../domain/leave";
import { isVariableKind, usesPatterns } from "../domain/work-style";
import type { Dependencies } from "./dependencies";
import { leaveTextOn } from "./leave-text";
import {
  isWorkdayRest,
  personalDayTypeFor,
  restLabelOf,
} from "./substitute-holiday";
import {
  isDecidedHoliday,
  monthlyTimesheetOf,
  rememberingTimesheets,
  workOnRestOf,
  workStyleOf,
} from "./timesheet";

/**
 * 承認された、働く日に取る休み（年次有給休暇、子の看護等休暇、介護休暇、代休）のうち、休んだことにならない日の見方。不具合 D-110、AC-E50
 * - 休日になった日：申請と承認の時は働く日でも、シフトの割り当て、会社の休日、人ごとの休日の曜日、勤務形態、締め日は後から変わる
 * - 働いた日：1日の休みの日に働いたか、前の日の残業が0時を過ぎたか、半休や時間単位の日に、休むはずの時間の半分より多く働いた
 *   時季を指定した日に出勤し、会社が労働を受け取ると、取得したことにならない（厚生労働省「改正労働基準法に関するQ&A」3-21）
 *   本人が請求した日と、半休、時間単位も同じと読む（D-111、D-112）
 * どちらも、残りが減り、年5日にも数えたままになる（労働基準法第39条）
 */

const approvedRestsOf = (dependencies: Dependencies, employee: Employee) =>
  dependencies.repositories.requests
    .list()
    .filter(
      (r) =>
        r.applicantId === employee.id &&
        r.status === RequestStatus.approved &&
        isWorkdayRest(r),
    );

/** 休んだことにならないわけ。次にすることが違うので、休日はシフトの割り当てで決まるもの、変形の法定休日、休日の決まりで決まるものを分ける。無ければ undefined */
function causeOf(
  dependencies: Dependencies,
  employee: Employee,
  request: AttendanceRequest,
) {
  const { targetDate: date } = request;
  /*
   * 休業と休職の期間の日は見ない。育児休業の申出の前に決まっていた日は、取ったものとして数え、賃金を払う（平3.12.20 基発712号の第6）
   * ほかの休業と休職は、会社の規則による（AC-E37）。誤りと知らせると、正しく数えている日を戻させてしまう
   */
  if (absenceOn(employee.absencePeriods, date) !== undefined) return undefined;
  if (isDecidedHoliday(dependencies, employee, date)) {
    const { kind } = workStyleOf(dependencies, employee, date);
    if (!usesPatterns(kind)) return "calendar" as const;
    // 変形の人の法定休日は、割り当てても休日のまま（AC-B25）
    return isVariableKind(kind) &&
      personalDayTypeFor(dependencies, employee.id)(date) ===
        DayType.legalHoliday
      ? ("legalHoliday" as const)
      : ("shift" as const);
  }
  const { closingDay } = dependencies.repositories.settings.get();
  return workOnRestOf(
    dependencies,
    employee,
    monthlyTimesheetOf(dependencies, employee, monthOfDate(date, closingDay)),
    date,
  );
}

const restKindOf = ({ kind, leave }: AttendanceRequest) =>
  kind === RequestKind.compensatoryLeave
    ? ("compensatory" as const)
    : (leave?.typeId ?? annualLeaveTypeId) === annualLeaveTypeId
      ? leave?.unit === LeaveUnit.hours
        ? // 時間単位は、年5日に数えない（平30.12.28 基発1228第15号）
          ("annualHours" as const)
        : ("annual" as const)
      : ("family" as const);

/** 休みの名前。全日でない時は「年次有給休暇（午前半休）」のように単位を添え、同じ日に2件ある時に見分けられるようにする */
const labelWithUnitOf = (
  dependencies: Dependencies,
  request: AttendanceRequest,
) => {
  const { applicantId, targetDate, leave } = request;
  const label = restLabelOf(dependencies, request);
  return leave === undefined || leave.unit === LeaveUnit.full
    ? label
    : `${label}（${leaveTextOn(dependencies, applicantId, targetDate, leave)}）`;
};

/** 休んだことにならない休みの日。古い順。from があれば、その日から後だけを見る */
export function unrestedLeavesOf(
  dependencies: Dependencies,
  employee: Employee,
  from = "",
) {
  return approvedRestsOf(dependencies, employee)
    .filter(({ targetDate }) => targetDate >= from)
    .flatMap((request) => {
      const cause = causeOf(dependencies, employee, request);
      if (cause === undefined) return [];
      return [
        {
          date: request.targetDate,
          label: labelWithUnitOf(dependencies, request),
          rest: restKindOf(request),
          cause,
        },
      ];
    })
    .toSorted((a, b) => a.date.localeCompare(b.date));
}

export type UnrestedLeave = ReturnType<typeof unrestedLeavesOf>[number];

/** 全員の、休んだことにならない休みの日。退職した人は入れない。前の版で承認された分（D-109）も、ここで分かる */
export function allUnrestedLeavesOf(current: Dependencies) {
  const dependencies = rememberingTimesheets(current);
  const today = toBusinessDate(dependencies.now());
  return dependencies.repositories.employees
    .list()
    .filter((employee) => !hasRetiredBy(employee, today))
    .flatMap((employee) =>
      unrestedLeavesOf(dependencies, employee).map((leave) => ({
        employee,
        ...leave,
      })),
    );
}

/**
 * シフトの割り当てを変えると、休日になる休みの日。今は休日でなく、変えた後に休日になる日だけを返す
 * 前から休日の日（前の版で承認された分）は返さない。その日のために、ほかの日の割り当てまで変えられなくなるため
 */
export function restsLosingWorkdayOf(
  dependencies: Dependencies,
  employee: Employee,
  dates: ReadonlySet<string>,
  after: readonly ShiftAssignment[],
) {
  const rests = approvedRestsOf(dependencies, employee).filter(
    ({ targetDate }) => dates.has(targetDate),
  );
  if (rests.length === 0) return [];
  const { repositories } = dependencies;
  const now = rememberingTimesheets(dependencies);
  // 保存せずに、変えた後の割り当てで同じ見方をする。働く日かを決める所を2つにしない（D-109 の再発防止）
  const changed = rememberingTimesheets({
    ...dependencies,
    repositories: {
      ...repositories,
      shiftAssignments: {
        ...repositories.shiftAssignments,
        listByEmployee: (id) =>
          id === employee.id
            ? [...after]
            : repositories.shiftAssignments.listByEmployee(id),
      },
    },
  });
  return rests
    .filter(
      ({ targetDate }) =>
        !isDecidedHoliday(now, employee, targetDate) &&
        isDecidedHoliday(changed, employee, targetDate),
    )
    .map((request) => ({
      date: request.targetDate,
      label: restLabelOf(dependencies, request),
    }))
    .toSorted((a, b) => a.date.localeCompare(b.date));
}
