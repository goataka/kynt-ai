export const DayType = {
  workday: "workday",
  scheduledHoliday: "scheduledHoliday",
  legalHoliday: "legalHoliday",
} as const;

export type DayType = (typeof DayType)[keyof typeof DayType];

export const dayTypeLabels: Readonly<Record<DayType, string>> = {
  workday: "出勤日",
  scheduledHoliday: "所定休日",
  legalHoliday: "法定休日",
};

/** 0 が日曜、6 が土曜 */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type CompanyCalendar = Readonly<{
  legalHolidayWeekday: Weekday;
  scheduledHolidayWeekdays: readonly Weekday[];
  /** 祝日と会社の休日。YYYY-MM-DD。所定休日として扱う */
  holidays: readonly string[];
}>;

const millisecondsPerDay = 86_400_000;

function toUtcMidnight(date: string) {
  const [year = 0, month = 1, day = 1] = date.split("-").map(Number);
  return Date.UTC(year, month - 1, day);
}

export function weekdayOf(date: string) {
  return new Date(toUtcMidnight(date)).getUTCDay() as Weekday;
}

export function addDays(date: string, days: number) {
  return new Date(toUtcMidnight(date) + days * millisecondsPerDay)
    .toISOString()
    .slice(0, "YYYY-MM-DD".length);
}

/** 法定休日を優先し、次に所定休日の曜日と祝日を見る */
export function dayTypeOf(date: string, calendar: CompanyCalendar): DayType {
  const weekday = weekdayOf(date);
  if (weekday === calendar.legalHolidayWeekday) return DayType.legalHoliday;
  const isScheduledHoliday =
    calendar.scheduledHolidayWeekdays.includes(weekday) ||
    calendar.holidays.includes(date);
  return isScheduledHoliday ? DayType.scheduledHoliday : DayType.workday;
}

/** 週は日曜から土曜。その日を含む週の日曜を返す */
export function weekStartOf(date: string) {
  return addDays(date, -weekdayOf(date));
}

/** YYYY-MM の月の日数 */
export function daysInMonth(month: string) {
  const [year = 0, monthNumber = 1] = month.split("-").map(Number);
  return new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
}
