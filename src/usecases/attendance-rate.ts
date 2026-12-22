import { toBusinessDate } from "../domain/business-date";
import type { Employee, EmployeeId } from "../domain/employee";
import {
  annualLeaveBalance,
  annualLeaveGrants,
  attendancePercentOf,
  isBelowEightyPercent,
  type AttendanceRate,
} from "../domain/leave";
import { actorOf } from "./actor";
import { recordAudit } from "./audit";
import type { Dependencies } from "./dependencies";
import { annualLeaveGrantsOf, takenLeavesOf } from "./leave";

/**
 * 年次有給休暇の基準日ごとの出勤率を、人事・労務が入れる。要件 E-11、受け入れ基準 AC-E10、AC-E11
 * 労働基準法第39条第1項、第2項、第10項。法令と機能の対応表の L-11
 * 全労働日と出勤日は人事・労務が数える。打刻の無い前の仕組みの期間や、休業の期間をこのシステムは数えられないため
 */

export class AttendanceRateRuleError extends Error {}

const describeRate = (rate: AttendanceRate | undefined) =>
  rate === undefined
    ? "なし（8割を満たすものとして付与）"
    : `${rate.grantDate}：全労働日${rate.workDays}日、出勤${rate.attendedDays}日（${attendancePercentOf(rate)}%）`;

/** 出勤率を入れられる基準日。入社から今日までの基準日 */
export function grantDatesOf(dependencies: Dependencies, employee: Employee) {
  const today = toBusinessDate(dependencies.now());
  return annualLeaveGrants(employee.hireDate, today).map((g) => g.grantDate);
}

function problemsOf(rate: AttendanceRate, grantDates: readonly string[]) {
  if (!grantDates.includes(rate.grantDate)) {
    return "出勤率を入れる基準日は、入社日から数えた今日までの基準日から選んでください。";
  }
  if (!Number.isInteger(rate.workDays) || rate.workDays < 1) {
    return "全労働日は1以上の整数で入れてください。";
  }
  if (
    !Number.isInteger(rate.attendedDays) ||
    rate.attendedDays < 0 ||
    rate.attendedDays > rate.workDays
  ) {
    return "出勤した日は、0から全労働日までの整数で入れてください。";
  }
  return undefined;
}

/**
 * 基準日の出勤率を入れる。8割未満なら、その基準日には付与しない。同じ基準日は置き換える
 * 付与しないことで、もう取った年次有給休暇が引けなくなる時は入れない。取った日を先に直す
 * 人事・労務だけができる。監査ログに変更前と変更後を残す。AC-E10、I-01
 */
export function recordAttendanceRate(
  dependencies: Dependencies,
  given: Employee,
  employeeId: EmployeeId,
  rate: AttendanceRate,
) {
  const actor = actorOf(dependencies, given.id, "出勤率を登録");
  if (!actor.roles.includes("hr")) {
    throw new AttendanceRateRuleError(
      "出勤率を入れられるのは、人事・労務です。",
    );
  }
  const { employees } = dependencies.repositories;
  const employee = employees.list().find(({ id }) => id === employeeId);
  if (!employee) {
    throw new AttendanceRateRuleError(
      `従業員 ${employeeId} が見つかりません。`,
    );
  }
  const problem = problemsOf(rate, grantDatesOf(dependencies, employee));
  if (problem) throw new AttendanceRateRuleError(problem);

  const before = employee.attendanceRates?.find(
    (r) => r.grantDate === rate.grantDate,
  );
  const updated: Employee = {
    ...employee,
    attendanceRates: [
      ...(employee.attendanceRates ?? []).filter(
        (r) => r.grantDate !== rate.grantDate,
      ),
      rate,
    ].toSorted((a, b) => a.grantDate.localeCompare(b.grantDate)),
  };
  const shortageOf = (e: Employee) => {
    const taken = takenLeavesOf(dependencies, e.id);
    const last = taken.reduce(
      (max, t) => (t.date > max ? t.date : max),
      toBusinessDate(dependencies.now()),
    );
    return annualLeaveBalance(
      annualLeaveGrantsOf(dependencies, e, last),
      taken,
      last,
    ).shortage;
  };
  if (
    isBelowEightyPercent(rate) &&
    shortageOf(updated) > shortageOf(employee)
  ) {
    throw new AttendanceRateRuleError(
      `${rate.grantDate}の付与を無くすと、承認済みの年次有給休暇が残りから引けなくなります。先に、その付与から取った休暇の扱いを決めてください。`,
    );
  }
  employees.save(updated);
  recordAudit(dependencies, {
    actorId: actor.id,
    action: "leave.attendanceRate",
    targetId: employee.id,
    detail: `${employee.name}の${rate.grantDate}の基準日`,
    before: describeRate(before),
    after: describeRate(rate),
  });
}
