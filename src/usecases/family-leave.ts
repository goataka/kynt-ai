import type { Employee } from "../domain/employee";
import { toBusinessDate } from "../domain/business-date";
import {
  childCareLeaveTypeId,
  familyCareLeaveTypeId,
  familyLeaveStatusOf,
  type FamilyLeaveTypeId,
} from "../domain/family-leave";
import type { Dependencies } from "./dependencies";
import { takenLeavesOf } from "./leave";

/** 人事・労務が入れた対象の人数。無い時は0人。要件 E-10 */
export const familyLeaveCountOf = (
  employee: Employee,
  typeId: FamilyLeaveTypeId,
) =>
  (typeId === childCareLeaveTypeId
    ? employee.childCareCount
    : employee.familyCareCount) ?? 0;

/**
 * 今日を含む年度の、子の看護等休暇と介護休暇の日数と残り。承認済みの予定も使った日に入れる。AC-E36
 * どちらの対象も0人なら、空にして画面に出さない
 */
export function familyLeaveSummaryOf(
  dependencies: Dependencies,
  employee: Employee,
  today = toBusinessDate(dependencies.now()),
) {
  const taken = takenLeavesOf(dependencies, employee.id);
  return ([childCareLeaveTypeId, familyCareLeaveTypeId] as const)
    .map((typeId) =>
      familyLeaveStatusOf(
        typeId,
        familyLeaveCountOf(employee, typeId),
        taken,
        today,
      ),
    )
    .filter(({ count }) => count > 0);
}
