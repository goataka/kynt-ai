import type { CompanyCalendar } from "./calendar";
import { annualLeaveTypeId, type LeaveType } from "./leave";
import {
  defaultOvertimeAgreement,
  type OvertimeAgreement,
} from "./overtime-agreement";

export type CompanySettings = Readonly<{
  id: typeof companySettingsId;
  calendar: CompanyCalendar;
  /** 休暇の種類。年次有給休暇は必ずある。要件 E-05 */
  leaveTypes: readonly LeaveType[];
  /** 36協定の上限と特別条項。要件 F-01 */
  overtimeAgreement: OvertimeAgreement;
  /**
   * 暫定：このシステムを使い始めた日。これより前に終わった年5日の期間は、記録が無いので判定しない
   * 無い時はすべての期間を判定する
   */
  startedOn?: string | undefined;
  /** 締め日。1日から28日。無い時は月末締め。要件 G-04 */
  closingDay?: number | undefined;
  /** 休息の時間（勤務間インターバル）。分。0は使わない。無い時は11時間。要件 C-07 */
  restIntervalMinutes?: number | undefined;
}>;

export const companySettingsId = "company";

/**
 * 暫定：設定が無い時の値。日曜を法定休日、土曜と祝日と年末年始を所定休日とする
 * 祝日は内閣府の「国民の祝日」による。2027年の春分の日（3月21日）と秋分の日（9月23日）は、国立天文台が2026-02-02に発表した令和9年暦要項による
 * 2027-03-21 の春分の日は日曜のため、翌日の 2027-03-22 が振替休日になる
 */
export const defaultCompanySettings: CompanySettings = {
  id: companySettingsId,
  overtimeAgreement: defaultOvertimeAgreement,
  /** 暫定：年次有給休暇のほかは、よくある特別休暇を置く */
  leaveTypes: [
    { id: annualLeaveTypeId, name: "年次有給休暇", paid: true },
    { id: "bereavement", name: "慶弔休暇", paid: true },
    { id: "special", name: "特別休暇", paid: true },
    { id: "unpaid", name: "無給休暇", paid: false },
  ],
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
      "2027-03-21",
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
