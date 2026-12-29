import { DayType } from "./calendar";
import type { EmployeeId } from "./employee";
import {
  minutesOf,
  overnightSpanOf,
  patternScheduledMinutesOf,
  type ShiftPattern,
  type WorkStyle,
} from "./work-style";

/**
 * シフトの割り当て。人と日ごとに1つ。要件 B-02、受け入れ基準 AC-B05
 * シフトの人の休日は会社の暦で決める。割り当ての無い日は、勤務形態の所定で計算する
 * 1か月単位の変形の人の休日は、割り当てで決める（variableDayTypeOf）
 */
export type ShiftAssignment = Readonly<{
  id: string;
  employeeId: EmployeeId;
  date: string;
  patternId: string;
  /** 割り当てた時の勤務形態。勤務パターンの番号は勤務形態ごとに振るので、どの勤務形態のパターンかを残す（D-067）。無いのは前の版の割り当て */
  workStyleId?: string | undefined;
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

/** 勤務の時間が昼の12時をまたぐか。夜勤は、次の日の12時を過ぎる時だけ */
export function crossesNoon(startTime: string, endTime: string) {
  const noon = 12 * 60;
  const start = minutesOf(startTime);
  const end = start + overnightSpanOf(startTime, endTime);
  return (
    (start < noon && noon < end) ||
    (start < noon + 24 * 60 && noon + 24 * 60 < end)
  );
}

export const patternLabelOf = (pattern: ShiftPattern) =>
  `${pattern.name}（${pattern.startTime}から${pattern.endTime}）`;

/**
 * 1か月単位の変形の人の、振替の前の日の区分。要件 B-07、D-09
 * 労働日と休日はシフトの割り当て（期間の前に特定した勤務パターン）で決まる
 * 勤務パターンを割り当てた日は出勤日。割り当ての無い日はその人の休日で、所定休日にする
 * 会社の暦の法定休日は、割り当てがあっても法定休日のまま（AC-B24、AC-B25）
 */
export function variableDayTypeOf(
  calendarDayTypeOf: (date: string) => DayType,
  isAssigned: (date: string) => boolean,
) {
  return (date: string): DayType => {
    const dayType = calendarDayTypeOf(date);
    if (dayType === DayType.legalHoliday) return dayType;
    return isAssigned(date) ? DayType.workday : DayType.scheduledHoliday;
  };
}
