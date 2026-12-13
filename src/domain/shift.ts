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
