import type { CompanyCalendar } from "./calendar";

export type CompanySettings = Readonly<{
  id: typeof companySettingsId;
  calendar: CompanyCalendar;
}>;

export const companySettingsId = "company";

/**
 * 暫定：設定が無い時の値。日曜を法定休日、土曜と祝日と年末年始を所定休日とする
 * 祝日は内閣府の「国民の祝日」による。2027年の春分と秋分は国立天文台の発表による
 */
export const defaultCompanySettings: CompanySettings = {
  id: companySettingsId,
  calendar: {
    legalHolidayWeekday: 0,
    scheduledHolidayWeekdays: [6],
    holidays: [
      "2026-11-03",
      "2026-11-23",
      "2026-12-29",
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
      "2027-01-02",
      "2027-01-03",
      "2027-01-11",
      "2027-02-11",
      "2027-02-23",
      "2027-03-22",
      "2027-04-29",
      "2027-05-03",
      "2027-05-04",
      "2027-05-05",
      "2027-07-19",
      "2027-08-11",
      "2027-09-20",
      "2027-09-23",
      "2027-10-11",
      "2027-11-03",
      "2027-11-23",
      "2027-12-29",
      "2027-12-30",
      "2027-12-31",
    ],
  },
};
