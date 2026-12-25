import { absenceDecisionIdOf } from "../domain/absence-decision";
import { approverIdsFor } from "../domain/approval";
import { toBusinessDate } from "../domain/business-date";
import { monthOfDate } from "../domain/closing";
import type { Employee, EmployeeId } from "../domain/employee";
import { recordAudit } from "./audit";
import type { Dependencies } from "./dependencies";
import { isClosedOn, reopenChangedMonths } from "./monthly-close";
import { monthlyTardinessOf } from "./tardiness";

/** 欠勤と決められない時に投げる。画面はこの文を出す */
export class AbsenceDecisionError extends Error {}

/**
 * その人の記録なしの日を欠勤と決められる人。本人、その人の上長（代理承認者を含む）、人事・労務、システム管理者
 * 監査と給与の担当は勤務表を読むだけで、決めない。新-77、AC-A17
 */
export function canDecideAbsence(
  dependencies: Dependencies,
  actor: Employee,
  employeeId: EmployeeId,
): boolean {
  if (actor.id === employeeId) return true;
  if (actor.roles.includes("hr") || actor.roles.includes("admin")) return true;
  return approverIdsFor(
    employeeId,
    dependencies.repositories.employees.list(),
    toBusinessDate(dependencies.now()),
  ).includes(actor.id);
}

export type AbsenceDecisionInput = Readonly<{
  employeeId: EmployeeId;
  date: string;
  /** true で欠勤と決め、false で取り消す */
  absent: boolean;
}>;

/**
 * 勤務表の記録なしの日を欠勤と決める、または取り消す。決めた人と時刻を残し、監査ログにも残す
 * 欠勤日数は給与の控除の元になるので、打刻を忘れただけの日を欠勤に数えないよう、人が決めた日だけを数える（労働基準法第24条）
 * 締めた月は変えない。確定や承認をした月は、未確定に戻して、確定と承認をやり直す（AC-G17）。新-77、AC-A17
 */
export function setAbsenceDecision(
  dependencies: Dependencies,
  actor: Employee,
  input: AbsenceDecisionInput,
) {
  const { repositories } = dependencies;
  const employee = repositories.employees
    .list()
    .find(({ id }) => id === input.employeeId);
  if (employee === undefined) {
    throw new AbsenceDecisionError("その従業員はいません。");
  }
  if (!canDecideAbsence(dependencies, actor, employee.id)) {
    throw new AbsenceDecisionError(
      "欠勤と決められるのは、本人、上長、人事・労務、システム管理者です。",
    );
  }
  if (isClosedOn(dependencies, employee.id, input.date)) {
    throw new AbsenceDecisionError(
      `${input.date}は締めた月に入るので、変えられません。締めの解除は、人事・労務かシステム管理者が締めと出力のタブで行います。`,
    );
  }
  const id = absenceDecisionIdOf(employee.id, input.date);
  const decided = repositories.absenceDecisions
    .listByEmployee(employee.id)
    .some((decision) => decision.id === id);
  if (input.absent) {
    if (decided) return;
    const { closingDay } = repositories.settings.get();
    const day = monthlyTardinessOf(
      dependencies,
      employee,
      monthOfDate(input.date, closingDay),
    ).days.get(input.date);
    // 前の数え方の月（確定した月）では、記録なしの日がすでに欠勤に数えられている
    if (!day?.noRecord && !day?.absent) {
      throw new AbsenceDecisionError(
        `${input.date}は記録なしの日ではないので、欠勤と決められません。欠勤と決められるのは、過ぎた出勤日で、打刻も休暇も無い日です。`,
      );
    }
    repositories.absenceDecisions.save({
      id,
      employeeId: employee.id,
      date: input.date,
      decidedBy: actor.id,
      decidedAt: dependencies.now().toISOString(),
    });
  } else {
    if (!decided) return;
    repositories.absenceDecisions.remove(id);
  }
  recordAudit(dependencies, {
    actorId: actor.id,
    action: input.absent ? "absence.decide" : "absence.undo",
    targetId: employee.id,
    detail: input.date,
    before: input.absent ? "記録なし" : "欠勤",
    after: input.absent ? "欠勤" : "記録なし",
  });
  reopenChangedMonths(dependencies, actor.id, employee.id, [input.date]);
}
