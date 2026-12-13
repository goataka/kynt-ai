import {
  hasRetiredBy,
  type Employee,
  type EmployeeId,
} from "../domain/employee";
import { toBusinessDate } from "../domain/business-date";
import {
  annualLeaveBalance,
  annualLeaveGrants,
  fiveDayStatuses,
  LeaveUnit,
  type TakenLeave,
} from "../domain/leave";
import {
  RequestKind,
  RequestStatus,
  type AttendanceRequest,
} from "../domain/request";
import type { Dependencies } from "./dependencies";

/**
 * 休暇の申請から取得の記録を作る
 * 暫定：種類の無い古い休暇の申請は、年次有給休暇の全日として扱う
 */
export function takenLeaveOf(request: AttendanceRequest): TakenLeave[] {
  if (request.kind !== RequestKind.leave) return [];
  return [
    {
      date: request.targetDate,
      typeId: request.leave?.typeId ?? "annual",
      unit: request.leave?.unit ?? LeaveUnit.full,
    },
  ];
}

/** 承認された休暇 */
export function takenLeavesOf(
  dependencies: Dependencies,
  employeeId: EmployeeId,
): TakenLeave[] {
  return dependencies.repositories.requests
    .list()
    .filter(
      (r) =>
        r.applicantId === employeeId && r.status === RequestStatus.approved,
    )
    .flatMap(takenLeaveOf);
}

/**
 * その日の年次有給休暇の付与、残日数、年5日の状況
 * 退職日より後の付与は無い。要件 H-01、E-01
 */
export function leaveSummaryOf(
  dependencies: Dependencies,
  employee: Employee,
  today = toBusinessDate(dependencies.now()),
) {
  const grantsUntil =
    employee.retireDate !== undefined && hasRetiredBy(employee, today)
      ? employee.retireDate
      : today;
  const grants = annualLeaveGrants(employee.hireDate, grantsUntil);
  const taken = takenLeavesOf(dependencies, employee.id);
  return {
    employee,
    grants,
    taken,
    balance: annualLeaveBalance(grants, taken, today),
    fiveDays: fiveDayStatuses(
      grants,
      taken,
      today,
      dependencies.repositories.settings.get().startedOn,
    ),
  };
}
