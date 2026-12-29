import type { EmployeeId } from "../domain/employee";
import { isHalfDay, leaveUnitText, type LeaveDetail } from "../domain/leave";
import { crossesNoon, styleWithPattern } from "../domain/shift";
import type { Dependencies } from "./dependencies";
import { shiftPatternOn, workStyleOf } from "./timesheet";

/**
 * 休暇の単位を画面で読む言葉にする。その日の勤務が昼をまたがない人（夕方からや夜勤）の半休は、
 * 午前と午後では自分の勤務のどちらか分からないので「勤務の前半」「勤務の後半」と呼ぶ。日数の数え方と保存する値は変えない
 * 始業と終業の決まっていない勤務（フレックスなど）と、割り当ての無い日は、午前と午後のまま。新-81、受け入れ基準 AC-E44
 */
export function leaveTextOn(
  dependencies: Dependencies,
  employeeId: EmployeeId,
  date: string,
  leave: Pick<LeaveDetail, "unit" | "hours">,
) {
  if (!isHalfDay(leave.unit) || date === "") return leaveUnitText(leave);
  const employee = dependencies.repositories.employees
    .list()
    .find(({ id }) => id === employeeId);
  if (employee === undefined) return leaveUnitText(leave);
  const style = workStyleOf(dependencies, employee, date);
  const { startTime, endTime } = styleWithPattern(
    style,
    shiftPatternOn(dependencies, employee, style, date),
  );
  return leaveUnitText(
    leave,
    startTime === undefined ||
      endTime === undefined ||
      crossesNoon(startTime, endTime),
  );
}
