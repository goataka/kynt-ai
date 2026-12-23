import { WorkStyleKind, type WorkStyle } from "./work-style";

/**
 * 清算期間が1か月を超えるフレックスタイム制。労働基準法第32条の3第2項、第32条の3の2
 * 各月は週平均50時間を超えた時間を法定外とし、最後の月に清算期間の総枠を超えた残りを足す
 * 根拠：厚生労働省「フレックスタイム制のわかりやすい解説＆導入の手引き」P.14〜P.16（法令と機能の対応表の S-43）
 * 要件 B-08、受け入れ基準 AC-B29〜AC-B31
 */

/** 清算期間の月数の上限。第32条の3第1項第2号 */
export const maxFlexSettlementMonths = 3;

/** 清算期間の月数。無い時は1か月 */
export const flexSettlementMonthsOf = (style: WorkStyle) =>
  style.kind === WorkStyleKind.flex ? (style.flexSettlementMonths ?? 1) : 1;

const monthIndexOf = (month: string) => {
  const [year = 0, mon = 1] = month.split("-").map(Number);
  return year * 12 + (mon - 1);
};

const monthOfIndex = (index: number) => {
  const year = Math.floor(index / 12);
  return `${year}-${String((index % 12) + 1).padStart(2, "0")}`;
};

/** その月を含む清算期間の月。古い順。清算期間が1か月なら、その月だけ */
export function flexSettlementMonthsFor(
  style: WorkStyle,
  month: string,
): readonly string[] {
  return cycleMonthsOf(
    flexSettlementMonthsOf(style),
    style.flexSettlementStartMonth,
    month,
  );
}

/**
 * 起算の月から count か月ごとに区切った時の、その月を含む期間の月。古い順
 * count が1以下か起算の月が無い時は、その月だけ。フレックスの清算期間と1年単位の変形の対象期間に使う
 */
export function cycleMonthsOf(
  count: number,
  start: string | undefined,
  month: string,
): readonly string[] {
  if (count <= 1 || start === undefined) return [month];
  const offset =
    (((monthIndexOf(month) - monthIndexOf(start)) % count) + count) % count;
  const first = monthIndexOf(month) - offset;
  return Array.from({ length: count }, (_, i) => monthOfIndex(first + i));
}

/** 1か月の週平均50時間の分。50時間×暦日数÷7を、分未満で切り捨てる。31日は221時間25分 */
export const fiftyHourLimitMinutesOf = (days: number) =>
  Math.floor((50 * 60 * days) / 7);

/** 清算期間の中のこの月の位置と、前の月までの実績 */
export type FlexSettlement = Readonly<{
  /** 清算期間の最後の月か。途中で退職した人は、退職した月も最後とする */
  isLast: boolean;
  /** 清算する期間の暦日数。途中で入社や退職をした人は、在籍した日数 */
  periodDays: number;
  /** この月より前の月の、法定休日を除いた労働時間の合計 */
  priorWorkedMinutes: number;
  /** この月より前の月で、週平均50時間を超えて法定外にした時間の合計 */
  priorExcessMinutes: number;
}>;

/**
 * 清算期間が1か月を超える時の、この月の法定外
 * worked はこの月の法定休日を除いた労働時間、days はこの月の暦日数
 */
export function flexMonthExcessOf(
  settlement: FlexSettlement,
  worked: number,
  days: number,
  frameMinutesOf: (days: number) => number,
) {
  const monthly = Math.max(0, worked - fiftyHourLimitMinutesOf(days));
  if (!settlement.isLast) return monthly;
  const total = settlement.priorWorkedMinutes + worked;
  const counted = settlement.priorExcessMinutes + monthly;
  const final = Math.max(
    0,
    total - counted - frameMinutesOf(settlement.periodDays),
  );
  return monthly + final;
}

/** フレックスの清算期間の総枠と、今までの総労働（法定休日の分を除く）、総枠までの残りと、超えた時間。要件 C-08、AC-C38 */
export type FlexFrame = Readonly<{
  frameMinutes: number;
  workedMinutes: number;
  remainingMinutes: number;
  excessMinutes: number;
}>;

/**
 * 清算期間の総枠と今までの総労働から、残りと超えた時間を出す
 * periodDays は清算期間の暦日数（途中で入社や退職をした人は在籍した日数）、workedMinutes は前の月からこの月までの総労働
 */
export function flexFrameOf(
  periodDays: number,
  workedMinutes: number,
  frameMinutesOf: (days: number) => number,
): FlexFrame {
  const frameMinutes = frameMinutesOf(periodDays);
  return {
    frameMinutes,
    workedMinutes,
    remainingMinutes: Math.max(0, frameMinutes - workedMinutes),
    excessMinutes: Math.max(0, workedMinutes - frameMinutes),
  };
}
