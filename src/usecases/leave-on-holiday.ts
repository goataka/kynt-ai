import { AbsenceKind, absenceOn } from "../domain/absence";
import { toBusinessDate } from "../domain/business-date";
import { hasRetiredBy, type Employee } from "../domain/employee";
import {
  RequestKind,
  RequestStatus,
  type AttendanceRequest,
} from "../domain/request";
import type { ShiftAssignment } from "../domain/shift";
import { annualLeaveTypeId } from "../domain/leave";
import { usesPatterns } from "../domain/work-style";
import type { Dependencies } from "./dependencies";
import { isWorkdayRest, restLabelOf } from "./substitute-holiday";
import {
  isDecidedHoliday,
  rememberingTimesheets,
  workStyleOf,
} from "./timesheet";

/**
 * 承認された、働く日に取る休み（年次有給休暇、子の看護等休暇、介護休暇、代休）の日が、後から休日になった時の見方。不具合 D-110
 * 申請と承認の時は働く日でも、シフトの割り当て、会社の休日、人ごとの休日の曜日、勤務形態、締め日、休業の期間は後から変わる
 * 休日のまま残ると、休まないのに残りが減り、年5日にも数える（労働基準法第39条）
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

/** 育児休業と介護休業の期間は、働く日が無い（平3.12.20 基発712号、AC-E37） */
const isInLeaveOfAbsence = (employee: Employee, date: string) => {
  const kind = absenceOn(employee.absencePeriods, date)?.kind;
  return kind === AbsenceKind.childcare || kind === AbsenceKind.familyCare;
};

/** 休日になっている休みの日と、直す所。古い順。from があれば、その日から後だけを見る */
export function restsTurnedHolidayOf(
  dependencies: Dependencies,
  employee: Employee,
  from = "",
) {
  return approvedRestsOf(dependencies, employee)
    .filter(({ targetDate }) => targetDate >= from)
    .flatMap((request) => {
      const { targetDate: date } = request;
      const absent = isInLeaveOfAbsence(employee, date);
      if (!absent && !isDecidedHoliday(dependencies, employee, date)) return [];
      const byShift =
        !absent && usesPatterns(workStyleOf(dependencies, employee, date).kind);
      return [
        {
          date,
          label: restLabelOf(dependencies, request),
          counted: countedTextOf(request),
          /** 直す所。シフトの割り当て、休業の期間、休日の決まり */
          cause: absent
            ? ("absence" as const)
            : byShift
              ? ("shift" as const)
              : ("calendar" as const),
        },
      ];
    })
    .toSorted((a, b) => a.date.localeCompare(b.date));
}

export type RestTurnedHoliday = ReturnType<typeof restsTurnedHolidayOf>[number];

const countedTextOf = (request: AttendanceRequest) =>
  request.kind === RequestKind.compensatoryLeave
    ? "代休を使ったことになったままです"
    : (request.leave?.typeId ?? annualLeaveTypeId) === annualLeaveTypeId
      ? "残りが減り、年5日にも数えたままです"
      : "残りが減ったままです";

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

/** 全員の、休日になっている休みの日。退職した人は入れない。前の版で承認された分（D-109）も、ここで分かる */
export function allRestsTurnedHolidayOf(current: Dependencies) {
  const dependencies = rememberingTimesheets(current);
  const today = toBusinessDate(dependencies.now());
  return dependencies.repositories.employees
    .list()
    .filter((employee) => !hasRetiredBy(employee, today))
    .flatMap((employee) =>
      restsTurnedHolidayOf(dependencies, employee).map((rest) => ({
        employee,
        ...rest,
      })),
    );
}
