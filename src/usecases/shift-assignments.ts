import { closingPeriodOf, monthOfDate } from "../domain/closing";
import { workStyleIdOn, type Employee } from "../domain/employee";
import type { ShiftAssignment } from "../domain/shift";
import type { Dependencies } from "./dependencies";

/**
 * シフトの割り当てを、その日の勤務形態と合わせて読む。不具合 D-067、受け入れ基準 AC-B39
 * 勤務パターンの番号は勤務形態ごとに P1 から振るので、番号だけでは、どの勤務形態のパターンか分からない。
 * 割り当てには、割り当てた時の勤務形態（workStyleId）を残し、その日の勤務形態と違う割り当ては使わない。
 * 勤務形態を残す前の割り当て（workStyleId が無い）は、どの勤務形態のつもりか決められないので、今までどおり読む。
 * 推測で直さず、勤務形態の変更の後の日なら、確かめが要る日として知らせる（ambiguousDatesOf）
 */

/** その日に使う勤務形態の番号。勤務形態の変更は締めの期間の初日からなので、期間の初日で決める */
export function styleIdForDate(
  dependencies: Dependencies,
  employee: Employee,
  date: string,
) {
  const { closingDay } = dependencies.repositories.settings.get();
  const { first } = closingPeriodOf(monthOfDate(date, closingDay), closingDay);
  return workStyleIdOn(employee, first);
}

const isStale = (
  dependencies: Dependencies,
  employee: Employee,
  assignment: ShiftAssignment,
) =>
  assignment.workStyleId !== undefined &&
  assignment.workStyleId !==
    styleIdForDate(dependencies, employee, assignment.date);

/** 計算と表示に使う割り当て。その日の勤務形態と違う勤務形態で割り当てたものを除く */
export function usableAssignmentsOf(
  dependencies: Dependencies,
  employee: Employee,
) {
  return dependencies.repositories.shiftAssignments
    .listByEmployee(employee.id)
    .filter((a) => !isStale(dependencies, employee, a));
}

/** 前の勤務形態で割り当てたので使っていない日。割り当て直しが要る */
export function staleDatesOf(dependencies: Dependencies, employee: Employee) {
  return dependencies.repositories.shiftAssignments
    .listByEmployee(employee.id)
    .filter((a) => isStale(dependencies, employee, a))
    .map(({ date }) => date)
    .toSorted();
}

/**
 * 勤務形態を残す前の割り当てで、勤務形態の変更の後の日。
 * 前の勤務形態のつもりで割り当てたかもしれないので、合っているかの確かめが要る
 */
export function ambiguousDatesOf(
  dependencies: Dependencies,
  employee: Employee,
) {
  const changes = employee.workStyleChanges ?? [];
  if (changes.length === 0) return [];
  const { closingDay } = dependencies.repositories.settings.get();
  return dependencies.repositories.shiftAssignments
    .listByEmployee(employee.id)
    .filter(({ workStyleId, date }) => {
      if (workStyleId !== undefined) return false;
      const { first } = closingPeriodOf(
        monthOfDate(date, closingDay),
        closingDay,
      );
      return changes.some(({ from }) => from <= first);
    })
    .map(({ date }) => date)
    .toSorted();
}

/**
 * 勤務形態の変更を保存する前に、勤務形態を残していない割り当てに、変更の前の勤務形態を残す。
 * 変更の前に割り当てたものは、変更の前の勤務形態のパターンのつもりなので、変更の後の日では使わず、割り当て直しを知らせる
 */
export function stampAssignmentsBeforeStyleChange(
  dependencies: Dependencies,
  before: Employee,
  next: Employee,
) {
  const changed =
    before.workStyleId !== next.workStyleId ||
    JSON.stringify(before.workStyleChanges ?? []) !==
      JSON.stringify(next.workStyleChanges ?? []);
  if (!changed) return;
  const { shiftAssignments } = dependencies.repositories;
  shiftAssignments
    .listByEmployee(before.id)
    .filter(({ workStyleId }) => workStyleId === undefined)
    .forEach((assignment) =>
      shiftAssignments.save({
        ...assignment,
        workStyleId: styleIdForDate(dependencies, before, assignment.date),
      }),
    );
}
