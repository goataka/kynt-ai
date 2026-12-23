import { leaveDaysOf, type LeaveType, type TakenLeave } from "./leave";

/*
 * 子の看護等休暇と介護休暇の根拠。2026-12-22 に確かめた
 * - 子の看護等休暇：育児・介護休業法第16条の2。小学校3年生の修了までの子が1人なら年5日、2人以上なら年10日
 * - 介護休暇：同法第16条の5。要介護状態の対象家族が1人なら年5日、2人以上なら年10日
 * - 年度は、事業主が別に定めなければ4月1日から翌年3月31日：同法施行規則第35条、第41条
 * - 時間単位でも取れる：同法施行規則第34条、第40条（令和3年1月1日から）
 *   厚生労働省「育児・介護休業法のあらまし」 https://www.mhlw.go.jp/stf/seisakunitsuite/bunya/0000130583.html
 * 子の年齢や家族の状態は持たず、人事・労務が入れた対象の人数だけで日数を決める。法令と機能の対応表の L-51、L-55
 */

export const childCareLeaveTypeId = "childCare";
export const familyCareLeaveTypeId = "familyCare";

export type FamilyLeaveTypeId =
  typeof childCareLeaveTypeId | typeof familyCareLeaveTypeId;

/** 法律で決まった休暇。会社の休暇の種類に無い時も足す。賃金の定めは無いので無給にしておき、会社が有給に変えられる */
export const familyLeaveTypes: readonly LeaveType[] = [
  { id: childCareLeaveTypeId, name: "子の看護等休暇", paid: false },
  { id: familyCareLeaveTypeId, name: "介護休暇", paid: false },
];

export const isFamilyLeaveType = (
  typeId: string,
): typeId is FamilyLeaveTypeId =>
  typeId === childCareLeaveTypeId || typeId === familyCareLeaveTypeId;

/** 会社の休暇の種類に、無い法律の休暇を足す */
export const withFamilyLeaveTypes = (types: readonly LeaveType[]) => [
  ...types,
  ...familyLeaveTypes.filter(({ id }) => !types.some((t) => t.id === id)),
];

/** 対象の人数から、年度の日数を決める。0人なら0日、1人なら5日、2人以上なら10日 */
export const familyLeaveDaysFor = (count: number) =>
  count <= 0 ? 0 : count === 1 ? 5 : 10;

/** その日を含む年度（4月1日から翌年3月31日） */
export function familyLeaveYearOf(date: string) {
  const year = Number(date.slice(0, 4));
  const start = Number(date.slice(5, 7)) >= 4 ? year : year - 1;
  return { first: `${start}-04-01`, last: `${start + 1}-03-31` };
}

export type FamilyLeaveStatus = Readonly<{
  typeId: FamilyLeaveTypeId;
  count: number;
  first: string;
  last: string;
  days: number;
  used: number;
  remaining: number;
  /** 1日分の時間数。1日の所定労働時間を時間に切り上げたもの（育児・介護休業法施行規則第34条、第40条） */
  dayHours: number;
  /** 年度の残りを時間で数えたもの。時間単位を取った時の残りを「4日と3時間」のように出すために使う */
  remainingHours: number;
}>;

/** 1日の所定労働時間（分）から、時間単位の1日分の時間数を出す。1時間に満たない端数は切り上げる。所定の無い勤務形態は8時間 */
export const familyLeaveDayHoursOf = (scheduledMinutes: number) =>
  scheduledMinutes > 0 ? Math.ceil(scheduledMinutes / 60) : 8;

/** 時間で数えた量を、「4日と3時間」のように読む */
export function familyLeaveAmountText(hours: number, dayHours: number) {
  const days = Math.floor(hours / dayHours);
  const rest = hours - days * dayHours;
  if (rest === 0) return `${days}日`;
  if (days === 0) return `${rest}時間`;
  return `${days}日と${rest}時間`;
}

/** その年度の日数、使った日数、残り。取得には承認待ちや予定も入れてよい（申請の時に足りるかを見るため） */
export function familyLeaveStatusOf(
  typeId: FamilyLeaveTypeId,
  count: number,
  taken: readonly TakenLeave[],
  date: string,
  dayHours = 8,
): FamilyLeaveStatus {
  const { first, last } = familyLeaveYearOf(date);
  const days = familyLeaveDaysFor(count);
  const inYear = taken.filter(
    (t) => t.typeId === typeId && t.date >= first && t.date <= last,
  );
  // 全日と半休は日で、時間単位は時間で数え、時間で足してから日に直す。AC-E38
  const usedHours =
    inYear.reduce((sum, t) => sum + leaveDaysOf(t.unit), 0) * dayHours +
    inYear.reduce(
      (sum, t) => sum + (t.unit === "hours" ? (t.hours ?? 0) : 0),
      0,
    );
  const remainingHours = days * dayHours - usedHours;
  return {
    typeId,
    count,
    first,
    last,
    days,
    used: usedHours / dayHours,
    remaining: remainingHours / dayHours,
    dayHours,
    remainingHours,
  };
}
