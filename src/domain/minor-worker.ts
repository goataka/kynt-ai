import type { Employee } from "./employee";
import type { DailyResult } from "./time-calculation";
import { weekStartOf } from "./calendar";
import {
  WorkStyleKind,
  isVariableKind,
  overnightSpanOf,
  patternScheduledMinutesOf,
  type ShiftPattern,
  type WorkStyle,
} from "./work-style";

/**
 * その日に満18歳未満か。要件 F-08、労働基準法第60条、第61条
 * 生年月日の代わりに18歳になる日（18歳の誕生日）だけを持つ。生年月日と同じ重さの個人の情報として扱う。その日から18歳として扱う
 */
export function isMinorOn(employee: Employee, date: string) {
  return employee.adultDate !== undefined && date < employee.adultDate;
}

/**
 * 18歳未満の人に使えない勤務形態。第60条第1項で、変形労働時間制（第32条の2、第32条の4）と
 * フレックスタイム制（第32条の3）は18歳未満の人に適用しない
 * 暫定：第60条第3項の例外（1週48時間、1日8時間の範囲の変形）は扱わない
 */
export function isForbiddenStyleForMinor(style: WorkStyle) {
  return style.kind === WorkStyleKind.flex || isVariableKind(style.kind);
}

/**
 * 18歳未満の人の、その日の労働のうち法令でさせられないものの名前
 * 法定外の時間外と法定休日の労働は第60条第1項（36協定を適用しない）、深夜は第61条第1項
 * 暫定：第61条の交替制の例外と第4項の事業の例外、第33条の災害の時の例外は扱わない
 */
export function minorWorkProblemsOf(day: DailyResult): string[] {
  return [
    day.legalOvertimeMinutes > 0 ? "時間外" : undefined,
    day.legalHolidayMinutes > 0 ? "休日労働" : undefined,
    day.nightMinutes > 0 ? "深夜" : undefined,
  ].filter((problem) => problem !== undefined);
}

const minutesOfTime = (time: string) => {
  const [hours = 0, minutes = 0] = time.split(":").map(Number);
  return hours * 60 + minutes;
};

/** 前の日、その日、次の日の22時から翌5時。勤務の日の0時からの分 */
const nightWindows = [-1, 0, 1].map((day) => ({
  start: day * 24 * 60 + 22 * 60,
  end: day * 24 * 60 + 29 * 60,
}));

/** 勤務パターンのうち、22時から翌5時にかかる分（休憩を引く前）。新-47 */
export function patternNightMinutesOf(
  pattern: Pick<ShiftPattern, "startTime" | "endTime">,
) {
  const start = minutesOfTime(pattern.startTime);
  const end = start + overnightSpanOf(pattern.startTime, pattern.endTime);
  return nightWindows.reduce(
    (total, window) =>
      total +
      Math.max(0, Math.min(end, window.end) - Math.max(start, window.start)),
    0,
  );
}

/** 18歳未満の人の1週の労働時間の上限。第60条第1項で36協定を使えないので、法定の40時間（第32条第1項） */
const minorWeeklyLimitMinutes = 40 * 60;

/**
 * 18歳未満の人のシフトを組む時点で、法令でさせられない日を返す。要件 F-08、新-47、受け入れ基準 AC-F38
 * 深夜（22時から翌5時、第61条第1項）にかかる勤務パターン、法定休日の割り当て（第60条第1項）、
 * 日曜から土曜の1週の所定の合計が40時間を超える週（第60条第1項）の、超えた日。週は渡した日の割り当てだけで数える
 * 保存は止めない。第61条の交替制の例外などは扱わないため、組む人が確かめて直す
 * 暫定：1日8時間はシフトの勤務パターンの上限（patternMaxMinutesOf）で守られる
 */
export function minorShiftProblemsOf(
  employee: Employee,
  days: readonly Readonly<{
    date: string;
    pattern: ShiftPattern | undefined;
    legalHoliday: boolean;
  }>[],
): ReadonlyMap<string, readonly string[]> {
  const problems = new Map<string, string[]>();
  const add = (date: string, problem: string) =>
    problems.set(date, [...(problems.get(date) ?? []), problem]);
  const weekTotals = new Map<string, number>();
  for (const { date, pattern, legalHoliday } of days) {
    if (!pattern || !isMinorOn(employee, date)) continue;
    if (patternNightMinutesOf(pattern) > 0) add(date, "深夜");
    if (legalHoliday) add(date, "法定休日");
    const week = weekStartOf(date);
    const before = weekTotals.get(week) ?? 0;
    const after = before + patternScheduledMinutesOf(pattern);
    weekTotals.set(week, after);
    if (before <= minorWeeklyLimitMinutes && after > minorWeeklyLimitMinutes) {
      add(date, "1週40時間を超える時間外");
    }
  }
  return problems;
}

/** 18歳未満の人のシフトの注意の文 */
export function minorShiftNoteOf(problems: readonly string[]) {
  return `18歳未満の人です。${problems.join("、")}の労働はさせられません（労働基準法第60条、第61条）。勤務パターンを変えてください。`;
}
