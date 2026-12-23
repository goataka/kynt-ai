import type { CompanyCalendar } from "./calendar";
import type { RequestKind } from "./request";
import { annualLeaveTypeId, type LeaveType } from "./leave";
import { familyLeaveTypes } from "./family-leave";
import {
  defaultOvertimeAgreement,
  type OvertimeAgreement,
} from "./overtime-agreement";

/** 給与向けのCSVの1列。key は列の中身、label は見出し。要件 G-05、AC-G16 */
export type PayrollLayoutColumn = Readonly<{ key: string; label: string }>;

export type CompanySettings = Readonly<{
  id: typeof companySettingsId;
  calendar: CompanyCalendar;
  /** 休暇の種類。年次有給休暇は必ずある。要件 E-05 */
  leaveTypes: readonly LeaveType[];
  /** 36協定の上限と特別条項。要件 F-01 */
  overtimeAgreement: OvertimeAgreement;
  /**
   * このシステムを使い始めた日。これより前に終わった年5日の期間は、記録が無いので判定しない
   * 無い時はすべての期間を判定する
   */
  startedOn?: string | undefined;
  /** 会社の名前。自社で始める時に登録し、画面の上に出す。無い時は出さない。AC-K33 */
  companyName?: string | undefined;
  /**
   * 試しのデータで動いている時だけ true。試しのデータの読み込みで付き、自社の登録では付かない
   * 自社で使い始めた後の打刻や締めた月は、労働基準法第109条で保存が要る記録なので、消したり置き換えたりできるのはこれが true の時だけ。L-21、AC-K35
   */
  demoData?: true | undefined;
  /**
   * 読み込んだ試しのデータの版。試しのデータの会社や人を変えたら上げる
   * 前の版で読み込んだデータがブラウザに残ると、紹介ページの説明と違う会社と人が出るため、知らせる。不具合 D-023
   */
  demoDataVersion?: number | undefined;
  /** 締め日。1日から28日。無い時は月末締め。要件 G-04 */
  closingDay?: number | undefined;
  /**
   * true の時は、全員を締めた月だけ給与向けのCSVを書き出せる。未確定のままの書き出しを止める。要件 G-09、AC-G14
   * 無い時は、未確定であることを確かめたうえで書き出せる（AC-G08）
   */
  closedPayrollExportOnly?: true | undefined;
  /**
   * 給与向けのCSVの列の並びと見出し。給与ソフトの取り込みの形に合わせる。無い時は初めの形（すべての列を決まった順で）
   * key は列の中身、label は見出し。入れない列は並べない。要件 G-05、AC-G16
   */
  payrollLayout?: readonly PayrollLayoutColumn[] | undefined;
  /**
   * 操作が無いまま、この分がたつと自動でログアウトする。共用の端末で、前の人のまま打刻されるのを防ぐ。無い時は使わない
   * 要件 K-31、AC-K66
   */
  autoLogoutMinutes?: number | undefined;
  /**
   * 2段の承認にする申請の種類。1段目は直属の上長（と代理承認者）、2段目はその上長の上長（と代理承認者）。無い時はどれも1段
   * 1段が既定（業務要件の回答、0045）。要件 D-07、AC-D29
   */
  twoStepApprovalKinds?: readonly RequestKind[] | undefined;
  /**
   * 勤務先（店舗、現場）の一覧。打刻の場所の名前で選べる。書き方が人ごとにずれて、勤務先ごとの集計がばらけるのを防ぐ
   * 無い時は手で書くだけ。一覧に無い場所（訪問先など）も手で書ける。要件 A-13、AC-A13
   */
  workSites?: readonly string[] | undefined;
  /**
   * 時間単位の年次有給休暇の労使協定（名前か締結日）。ある時だけ、年次有給休暇を1時間単位で年5日分まで取れる
   * 無い時は取れない（第39条第4項）。要件 E-06、AC-E41
   */
  hourlyAnnualLeaveAgreement?: string | undefined;
  /** 勤務間インターバル（休息の時間）。分。無い時は11時間、0は使わない。要件 C-07、AC-C20 から AC-C22 */
  restIntervalMinutes?: number | undefined;
}>;

export const companySettingsId = "company";

/**
 * 設定が無い時の値。日曜を法定休日、土曜と祝日と年末年始を所定休日とする
 * 祝日は内閣府の「国民の祝日」による。2027年の春分の日（3月21日）と秋分の日（9月23日）は、国立天文台が2026-02-02に発表した令和9年暦要項による
 * 2027-03-21 の春分の日は日曜のため、翌日の 2027-03-22 が振替休日になる
 */
export const defaultCompanySettings: CompanySettings = {
  id: companySettingsId,
  overtimeAgreement: defaultOvertimeAgreement,
  /** 年次有給休暇のほかは、よくある特別休暇と、子の看護等休暇と介護休暇を置く */
  leaveTypes: [
    { id: annualLeaveTypeId, name: "年次有給休暇", paid: true },
    { id: "bereavement", name: "慶弔休暇", paid: true },
    { id: "special", name: "特別休暇", paid: true },
    { id: "unpaid", name: "無給休暇", paid: false },
    ...familyLeaveTypes,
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

/** 自動でログアウトするまでの分の上限。1日の勤務より長くはしない */
export const maxAutoLogoutMinutes = 480;

/** 自動でログアウトするまでの分の問題。無い時は undefined */
export function autoLogoutProblemOf(minutes: number): string | undefined {
  if (
    !Number.isInteger(minutes) ||
    minutes < 1 ||
    minutes > maxAutoLogoutMinutes
  ) {
    return `自動でログアウトするまでの時間は、1分から${maxAutoLogoutMinutes}分までの整数で入れてください。使わない時は空にします。`;
  }
  return undefined;
}
