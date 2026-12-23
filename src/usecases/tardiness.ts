import { absenceOn } from "../domain/absence";
import { toBusinessDate } from "../domain/business-date";
import { isEmployedOn, type Employee } from "../domain/employee";
import {
  noTardiness,
  tardinessOf,
  totalTardiness,
  type DayTardiness,
} from "../domain/tardiness";
import type { Dependencies } from "./dependencies";
import { monthlyTimesheetOf, scheduledWorkdayOf } from "./timesheet";

/**
 * その月の分の、日ごとの遅刻、早退、欠勤と、月の回数と時間。要件 A-10
 * 在籍していない日と、このシステムを使い始めた日より前の日は、打刻が無くても欠勤にしない
 */
export function monthlyTardinessOf(
  dependencies: Dependencies,
  employee: Employee,
  month: string,
  timesheet = monthlyTimesheetOf(dependencies, employee, month),
) {
  const today = toBusinessDate(dependencies.now());
  const { startedOn } = dependencies.repositories.settings.get();
  const { result, styleOn, patternOn, punchesByDate, leaves } = timesheet;
  const isScheduledWorkday = scheduledWorkdayOf(
    dependencies,
    employee,
    timesheet,
  );
  const days = new Map<string, DayTardiness>(
    result.days.map((day) => {
      // 出勤日でない日は判定しない。週の所定労働日数の少ない人の平日を欠勤にしない。勤務表の記録なしと同じ見方。D-041
      const counted =
        isEmployedOn(employee, day.date) &&
        (startedOn === undefined || startedOn <= day.date) &&
        isScheduledWorkday(day.date);
      return [
        day.date,
        counted
          ? tardinessOf({
              date: day.date,
              dayType: day.dayType,
              punches: punchesByDate.get(day.date) ?? [],
              style: styleOn(day.date),
              hasShiftPattern: patternOn(day.date) !== undefined,
              // 育児休業や休職などの期間の日は、欠勤にしない（勤務表の記録なしと同じ。AC-E24）
              hasLeave:
                leaves.some((leave) => leave.date === day.date) ||
                absenceOn(employee.absencePeriods, day.date) !== undefined,
              today,
            })
          : noTardiness,
      ];
    }),
  );
  return { days, totals: totalTardiness([...days.values()]) };
}
