import {
  hasRetiredBy,
  workStyleIdOn,
  type Employee,
  type EmployeeId,
} from "../domain/employee";
import {
  weeklyScheduledMinutesOf,
  weeklyWorkDaysOf,
} from "../domain/work-style";
import { toBusinessDate } from "../domain/business-date";
import {
  annualDaysOf,
  annualLeaveBalance,
  annualLeaveTypeId,
  annualLeaveGrants,
  fiveDayStatuses,
  lastAnnualLeaveDate,
  LeaveUnit,
  plannedAnnualLeaveBalance,
  leavesOverlap,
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
 * 種類の無い古い休暇の申請は、年次有給休暇の全日として扱う（種類を足す前のデータのため）
 */
export function takenLeaveOf(request: AttendanceRequest): TakenLeave[] {
  if (request.kind !== RequestKind.leave) return [];
  return [
    {
      date: request.targetDate,
      typeId: request.leave?.typeId ?? "annual",
      unit: request.leave?.unit ?? LeaveUnit.full,
      ...(request.leave?.hours === undefined
        ? {}
        : { hours: request.leave.hours }),
      ...(request.leave?.dayHours === undefined
        ? {}
        : { dayHours: request.leave.dayHours }),
      ...(request.designation ? { designated: true } : {}),
      ...(request.plan ? { planned: true } : {}),
    },
  ];
}

const overlaps = (a: TakenLeave, b: TakenLeave) =>
  a.date === b.date && leavesOverlap(a.unit, b.unit);

/**
 * 同じ日に重なる休暇を1つにする。全日があれば全日を残し、同じ長さなら初めの1件を残す（D-107）
 * 午前半休と午後半休、半休と時間単位は重ならないので、どちらも残す
 */
const withoutOverlap = (leaves: readonly TakenLeave[]) =>
  leaves.filter(
    (leave, index) =>
      !leaves.some(
        (other, at) =>
          at !== index &&
          overlaps(other, leave) &&
          (other.unit === leave.unit
            ? at < index
            : other.unit === LeaveUnit.full),
      ),
  );

/**
 * 承認された休暇。同じ日に重なる休暇は、1日と数える
 * 前の版では、同じ日の全日の年休を2件承認でき、残りが2日減り、年5日にも2日と数えた（不具合 D-107）
 */
export function takenLeavesOf(
  dependencies: Dependencies,
  employeeId: EmployeeId,
): TakenLeave[] {
  return withoutOverlap(
    dependencies.repositories.requests
      .list()
      .filter(
        (r) =>
          r.applicantId === employeeId && r.status === RequestStatus.approved,
      )
      .flatMap(takenLeaveOf),
  );
}

/**
 * その日までの年次有給休暇の付与。付与日数は基準日の勤務形態の週の所定で決める
 * 週30時間未満かつ週4日以下なら比例付与。要件 E-01、E-07
 */
export function annualLeaveGrantsOf(
  dependencies: Dependencies,
  employee: Employee,
  until: string,
) {
  const styles = dependencies.repositories.workStyles.list();
  return annualLeaveGrants(
    employee.hireDate,
    until,
    (date) => {
      const id = workStyleIdOn(employee, date);
      const style = styles.find((s) => s.id === id);
      return style
        ? {
            days: weeklyWorkDaysOf(style),
            minutes: weeklyScheduledMinutesOf(style),
          }
        : undefined;
    },
    (grantDate) =>
      employee.attendanceRates?.find((r) => r.grantDate === grantDate),
  );
}

/**
 * 承認待ちの年次有給休暇。同じ日に重なる分と、承認された休暇と重なる分は入れない（D-107）
 * 休暇の画面の申請中の日数と、年5日の申請中の日数で、同じ数え方を使う
 */
export function pendingAnnualLeavesOf(
  dependencies: Dependencies,
  employeeId: EmployeeId,
): TakenLeave[] {
  const taken = takenLeavesOf(dependencies, employeeId);
  const pending = dependencies.repositories.requests
    .list()
    .filter(
      (r) => r.applicantId === employeeId && r.status === RequestStatus.pending,
    )
    .flatMap(takenLeaveOf)
    .filter((leave) => !taken.some((other) => overlaps(other, leave)));
  return withoutOverlap(pending).filter((t) => t.typeId === annualLeaveTypeId);
}

/**
 * その日の年次有給休暇の付与、残日数、年5日の状況
 * balance は今日の時点の残り。planned は承認済みの予定（今日より後の休暇）を引いた残り。AC-E28
 * 承認待ちの申請はどちらにも入れず、pendingDays に分けて出す
 * 退職日より後の付与は無い。要件 H-01、E-01、E-02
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
  const grants = annualLeaveGrantsOf(dependencies, employee, grantsUntil);
  const taken = takenLeavesOf(dependencies, employee.id);
  // 予定の最後の日までの付与。付与の日をまたぐ予定を、その日に使える付与から引くため。退職日より後の付与は無い
  const lastPlanned = lastAnnualLeaveDate(taken, grantsUntil);
  const planGrantsUntil =
    employee.retireDate !== undefined && employee.retireDate < lastPlanned
      ? employee.retireDate
      : lastPlanned;
  return {
    employee,
    grants,
    taken,
    balance: annualLeaveBalance(grants, taken, today),
    planned: plannedAnnualLeaveBalance(
      annualLeaveGrantsOf(dependencies, employee, planGrantsUntil),
      taken,
      today,
    ),
    // 半日は0.5日。時間単位は、1日の所定に対する割合
    pendingDays: pendingAnnualLeavesOf(dependencies, employee.id).reduce(
      (sum, t) => sum + annualDaysOf(t),
      0,
    ),
    fiveDays: fiveDayStatuses(
      grants,
      taken,
      today,
      dependencies.repositories.settings.get().startedOn,
    ),
  };
}
