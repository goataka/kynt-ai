import { approverIdsFor } from "../domain/approval";
import { daysOf, closingPeriodOf, type Period } from "../domain/closing";
import { toBusinessDate } from "../domain/business-date";
import { addDays } from "../domain/calendar";
import type { Employee, EmployeeId } from "../domain/employee";
import { shiftAssignmentIdOf, patternLabelOf } from "../domain/shift";
import {
  WorkStyleKind,
  patternScheduledMinutesOf,
  usesPatterns,
  type ShiftPattern,
} from "../domain/work-style";
import { periodFrameMinutesOf } from "../domain/time-calculation";
import { actorOf } from "./actor";
import { recordAudit } from "./audit";
import type { Dependencies } from "./dependencies";
import { isClosedOn } from "./monthly-close";
import { workStyleOf } from "./timesheet";

/**
 * シフトの割り当て。要件 B-02、受け入れ基準 AC-B05
 * 暫定：人事・労務、システム管理者と、その人の承認者（上長と代理承認者）が割り当てる
 * 休日は会社の暦で決める。割り当ての無い日は、勤務形態の所定で計算する
 */
export class ShiftRuleError extends Error {}

export function canAssignShiftsOf(
  actor: Employee,
  employee: Employee,
  employees: readonly Employee[],
  today: string,
) {
  return (
    actor.roles.includes("hr") ||
    actor.roles.includes("admin") ||
    approverIdsFor(employee.id, employees, today).includes(actor.id)
  );
}

/** シフトを割り当てられる人のうち、その月にシフトか1か月単位の変形の勤務形態の人 */
export function shiftEmployeesFor(
  dependencies: Dependencies,
  actor: Employee,
  month: string,
) {
  const employees = dependencies.repositories.employees.list();
  const { first } = periodOf(dependencies, month);
  const today = toBusinessDate(dependencies.now());
  return employees.filter(
    (employee) =>
      canAssignShiftsOf(actor, employee, employees, today) &&
      usesPatterns(workStyleOf(dependencies, employee, first).kind),
  );
}

function periodOf(dependencies: Dependencies, month: string): Period {
  return closingPeriodOf(
    month,
    dependencies.repositories.settings.get().closingDay,
  );
}

const datesOf = (period: Period) =>
  Array.from({ length: daysOf(period) }, (_, i) => addDays(period.first, i));

/** その月の日ごとの割り当て。割り当ての無い日は空の文字 */
export function shiftMonthOf(
  dependencies: Dependencies,
  employee: Employee,
  month: string,
) {
  const period = periodOf(dependencies, month);
  // 勤務形態の変更は締めの期間の初日からなので、期間の初日の勤務形態を使う
  const style = workStyleOf(dependencies, employee, period.first);
  const assigned = new Map(
    dependencies.repositories.shiftAssignments
      .listByEmployee(employee.id)
      .map((a) => [a.date, a.patternId]),
  );
  const days = datesOf(period).map((date) => ({
    date,
    patternId: assigned.get(date) ?? "",
  }));
  const patterns = style.patterns ?? [];
  return {
    period,
    style,
    patterns,
    days,
    variable:
      style.kind === WorkStyleKind.variableMonthly
        ? {
            frameMinutes: periodFrameMinutesOf(daysOf(period)),
            scheduledMinutes: scheduledTotalOf(
              days.map(({ patternId }) => patternId),
              patterns,
            ),
          }
        : undefined,
  };
}

/** 割り当てた勤務パターンの所定の合計。割り当ての無い日は0 */
function scheduledTotalOf(
  patternIds: readonly string[],
  patterns: readonly ShiftPattern[],
) {
  return patternIds.reduce((total, patternId) => {
    const pattern = patterns.find(({ id }) => id === patternId);
    return total + (pattern ? patternScheduledMinutesOf(pattern) : 0);
  }, 0);
}

export type ShiftMonthInput = Readonly<{
  employeeId: EmployeeId;
  month: string;
  /** 日付と勤務パターンの番号。空の文字は割り当てを外す */
  patternIds: Readonly<Record<string, string>>;
}>;

/**
 * 1か月単位の変形の割り当てを確かめる。要件 B-07
 * 変形期間（締めの期間）が始まった後は、その期間の割り当てを変えられない（昭63.1.1 基発1号）
 * 所定の合計が総枠を超える割り当ては保存しない（第32条の2）
 */
function variableProblemOf(
  dependencies: Dependencies,
  period: Period,
  variable: Readonly<{ frameMinutes: number }>,
  scheduledAfter: () => number,
) {
  if (toBusinessDate(dependencies.now()) >= period.first) {
    throw new ShiftRuleError(
      `変形期間（${period.first}から${period.last}）が始まったので、この期間の割り当ては変えられません（労働基準法第32条の2）。`,
    );
  }
  const total = scheduledAfter();
  if (total > variable.frameMinutes) {
    throw new ShiftRuleError(
      `所定の合計${hoursOf(total)}が、総枠の${hoursOf(variable.frameMinutes)}を超えます（労働基準法第32条の2）。`,
    );
  }
}

const hoursOf = (minutes: number) =>
  `${Math.floor(minutes / 60)}時間${minutes % 60}分`;

/**
 * その月のシフトを保存する。変えた日だけを監査ログに残す
 * 締めた月は変えられない。要件 G-02
 */
export function saveShiftMonth(
  dependencies: Dependencies,
  given: Employee,
  input: ShiftMonthInput,
) {
  const actor = actorOf(dependencies, given.id, "シフトを割り当て");
  const { employees, shiftAssignments } = dependencies.repositories;
  const employee = employees.list().find(({ id }) => id === input.employeeId);
  if (!employee) throw new ShiftRuleError("その従業員はいません。");
  if (
    !canAssignShiftsOf(
      actor,
      employee,
      employees.list(),
      toBusinessDate(dependencies.now()),
    )
  ) {
    throw new ShiftRuleError(
      "シフトを割り当てられるのは、人事・労務、システム管理者と、その人の上長と代理承認者です。",
    );
  }
  const current = shiftMonthOf(dependencies, employee, input.month);
  if (!usesPatterns(current.style.kind)) {
    throw new ShiftRuleError(
      `${employee.name}さんのこの月の勤務形態は、シフトでも1か月単位の変形でもありません。`,
    );
  }
  const changes = current.days
    .map(({ date, patternId }) => ({
      date,
      before: patternId,
      after: input.patternIds[date] ?? patternId,
    }))
    .filter(({ before, after }) => before !== after);
  const patternOf = (patternId: string) =>
    current.patterns.find(({ id }) => id === patternId);
  const labelOf = (patternId: string) => {
    const pattern = patternOf(patternId);
    if (patternId === "" || !pattern)
      return patternId === "" ? "なし" : patternId;
    return patternLabelOf(pattern);
  };
  const unknown = changes.find(
    ({ after }) => after !== "" && !patternOf(after),
  );
  if (unknown) {
    throw new ShiftRuleError(`勤務パターン ${unknown.after} はありません。`);
  }
  const closed = changes.find(({ date }) =>
    isClosedOn(dependencies, employee.id, date),
  );
  if (closed) {
    throw new ShiftRuleError(
      `${closed.date}は締めた月に入るので、シフトを変えられません。締めの解除は、人事・労務かシステム管理者が締めと出力のタブで行います。`,
    );
  }
  if (current.variable && changes.length > 0) {
    variableProblemOf(dependencies, current.period, current.variable, () =>
      scheduledTotalOf(
        current.days.map(
          ({ date, patternId }) => input.patternIds[date] ?? patternId,
        ),
        current.patterns,
      ),
    );
  }
  changes.forEach(({ date, before, after }) => {
    const id = shiftAssignmentIdOf(employee.id, date);
    if (after === "") {
      shiftAssignments.remove(id);
    } else {
      shiftAssignments.save({
        id,
        employeeId: employee.id,
        date,
        patternId: after,
      });
    }
    recordAudit(dependencies, {
      actorId: actor.id,
      action: "shift.assign",
      targetId: employee.id,
      detail: date,
      before: labelOf(before),
      after: labelOf(after),
    });
  });
  return changes.length;
}
