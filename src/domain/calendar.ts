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

/**
 * 休日の曜日の決まり。会社の暦と、人ごとの休日の曜日で使う
 * 人ごとの休日の曜日は、拠点や職種で休みの曜日が違う人のため。要件 F-11、AC-H19
 */
export type HolidayWeekdays = Readonly<{
  legalHolidayWeekday: Weekday;
  scheduledHolidayWeekdays: readonly Weekday[];
}>;

/** その人の暦。人ごとの休日の曜日があれば会社の曜日の決まりだけを置き換え、祝日と会社の休日はそのまま使う。要件 F-11、AC-C29 */
export const calendarFor = (
  company: CompanyCalendar,
  own: HolidayWeekdays | undefined,
): CompanyCalendar =>
  own === undefined
    ? company
    : {
        ...company,
        legalHolidayWeekday: own.legalHolidayWeekday,
        scheduledHolidayWeekdays: own.scheduledHolidayWeekdays,
      };

export const weekdayNames = ["日", "月", "火", "水", "木", "金", "土"];

const isWeekday = (day: number) =>
  Number.isInteger(day) && day >= 0 && day <= 6;

/**
 * 曜日の決まりが正しいか。法定休日の曜日は必ず1つ置き、所定休日の曜日と重ねない
 * 重なる曜日は黙って捨てず、理由を出して断る。要件 H-03、受け入れ基準 AC-H12、AC-H19
 */
export function weekdayProblemOf(weekdays: HolidayWeekdays) {
  const { legalHolidayWeekday, scheduledHolidayWeekdays } = weekdays;
  if (![legalHolidayWeekday, ...scheduledHolidayWeekdays].every(isWeekday)) {
    return "曜日は日曜から土曜の中から選んでください。";
  }
  if (scheduledHolidayWeekdays.includes(legalHolidayWeekday)) {
    return `${weekdayNames[legalHolidayWeekday]}曜は所定休日の曜日なので、法定休日の曜日にできません。先に所定休日の曜日から外してください。`;
  }
  return undefined;
}

/** 曜日の決まりを「法定休日 日、所定休日 土」の形で書く。監査ログに使う */
export function describeWeekdays(weekdays: HolidayWeekdays) {
  const scheduled = [...weekdays.scheduledHolidayWeekdays]
    .sort()
    .map((day) => weekdayNames[day])
    .join("");
  return `法定休日 ${weekdayNames[weekdays.legalHolidayWeekday]}、所定休日 ${scheduled || "なし"}`;
}

const millisecondsPerDay = 86_400_000;

/**
 * 同じ文字からは、いつも同じ答えになる暦の計算を、一度だけにする。1000人の知らせでは、同じ日を何十万回も数えるため
 * 覚える数を超えたら、忘れて始めからにする
 */
function remembered<T>(calculate: (text: string) => T, limit = 10_000) {
  const known = new Map<string, T>();
  return (text: string) => {
    const found = known.get(text);
    if (found !== undefined) return found;
    const value = calculate(text);
    if (known.size >= limit) known.clear();
    known.set(text, value);
    return value;
  };
}

const toUtcMidnight = remembered((date) => {
  const [year = 0, month = 1, day = 1] = date.split("-").map(Number);
  return Date.UTC(year, month - 1, day);
});

const utcDateText = remembered((time) =>
  new Date(Number(time)).toISOString().slice(0, "YYYY-MM-DD".length),
);

export function weekdayOf(date: string) {
  return new Date(toUtcMidnight(date)).getUTCDay() as Weekday;
}

export function addDays(date: string, days: number) {
  return utcDateText(String(toUtcMidnight(date) + days * millisecondsPerDay));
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
export const daysInMonth = remembered((month) => {
  const [year = 0, monthNumber = 1] = month.split("-").map(Number);
  return new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
});
