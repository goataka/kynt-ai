/**
 * 割増賃金の割増の分の金額。要件 C-06、受け入れ基準 AC-C31、AC-C32
 * 労働基準法第37条、割増賃金令。法令と機能の対応表の L-06、L-07
 * 時間外は2割5分、月60時間を超えた時間外は5割、法定休日は3割5分、深夜は2割5分
 * 深夜の割増は、時間外と休日の割増に足す（時間外の深夜は5割、休日の深夜は6割、60時間超の深夜は7割5分）
 * 時間外と休日の時間の通常の賃金（10割）の分は入れない。時給の人は時給に、月給の人は別に払うため
 */

export const premiumPercents = {
  overtime: 25,
  overSixtyHours: 50,
  legalHoliday: 35,
  night: 25,
} as const;

export type PremiumKind = keyof typeof premiumPercents;

export type PremiumMinutes = Readonly<Record<PremiumKind, number>>;

export type PremiumAmounts = Readonly<
  Record<PremiumKind, number> & { total: number }
>;

/** 1時間あたりの賃金（円）の上限。入れ間違いを止めるため */
export const maxHourlyWage = 100_000;

/**
 * 割増の分の金額（円）。分の数はそのまま使い、月の合計の金額の円未満を四捨五入する
 * 50銭未満の切り捨てと、50銭以上の切り上げは通達で認められる処理。出典は対応表の S-42
 */
export function premiumAmountOf(
  hourlyWage: number,
  percent: number,
  minutes: number,
) {
  const numerator = hourlyWage * percent * minutes;
  const denominator = 100 * 60;
  return Math.floor((2 * numerator + denominator) / (2 * denominator));
}

/** 区分ごとの割増の分の金額と合計 */
export function premiumAmountsOf(
  hourlyWage: number,
  minutes: PremiumMinutes,
): PremiumAmounts {
  const amounts = {
    overtime: premiumAmountOf(
      hourlyWage,
      premiumPercents.overtime,
      minutes.overtime,
    ),
    overSixtyHours: premiumAmountOf(
      hourlyWage,
      premiumPercents.overSixtyHours,
      minutes.overSixtyHours,
    ),
    legalHoliday: premiumAmountOf(
      hourlyWage,
      premiumPercents.legalHoliday,
      minutes.legalHoliday,
    ),
    night: premiumAmountOf(hourlyWage, premiumPercents.night, minutes.night),
  };
  return {
    ...amounts,
    total:
      amounts.overtime +
      amounts.overSixtyHours +
      amounts.legalHoliday +
      amounts.night,
  };
}
