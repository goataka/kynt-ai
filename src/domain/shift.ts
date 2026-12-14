import { DayType } from "./calendar";
import type { EmployeeId } from "./employee";
import {
  patternScheduledMinutesOf,
  type ShiftPattern,
  type WorkStyle,
} from "./work-style";

/**
 * シフトの割り当て。人と日ごとに1つ。要件 B-02、受け入れ基準 AC-B05
 * 暫定：休日は会社の暦で決める。割り当ての無い日は、勤務形態の所定で計算する
 */
export type ShiftAssignment = Readonly<{
  id: string;
  employeeId: EmployeeId;
  date: string;
  patternId: string;
}>;

export const shiftAssignmentIdOf = (employeeId: EmployeeId, date: string) =>
  `${employeeId}:${date}`;

/** 勤務パターンを割り当てた日の勤務形態。所定と始業、終業、休憩をパターンにする */
export function styleWithPattern(
  style: WorkStyle,
  pattern: ShiftPattern | undefined,
): WorkStyle {
  if (!pattern) return style;
  return {
    ...style,
    scheduledMinutes: patternScheduledMinutesOf(pattern),
    startTime: pattern.startTime,
    endTime: pattern.endTime,
    breakMinutes: pattern.breakMinutes,
  };
}

export const patternLabelOf = (pattern: ShiftPattern) =>
  `${pattern.name}（${pattern.startTime}から${pattern.endTime}）`;

/**
 * 1か月単位の変形の人の、その日の区分。要件 B-07
 * 会社の暦で所定休日の日に勤務パターンを割り当てたら、勤務日にする。法定休日は変えない
 * 暫定：割り当ての無い日は会社の暦のまま。所定は0として計算する
 */
export function variableDayTypeOf(
  calendarDayTypeOf: (date: string) => DayType,
  isAssigned: (date: string) => boolean,
) {
  return (date: string): DayType => {
    const dayType = calendarDayTypeOf(date);
    return dayType === DayType.scheduledHoliday && isAssigned(date)
      ? DayType.workday
      : dayType;
  };
}
