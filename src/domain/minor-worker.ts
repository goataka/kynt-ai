import type { Employee } from "./employee";
import type { DailyResult } from "./time-calculation";
import { WorkStyleKind, type WorkStyle } from "./work-style";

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
  return (
    style.kind === WorkStyleKind.flex ||
    style.kind === WorkStyleKind.variableMonthly
  );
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
