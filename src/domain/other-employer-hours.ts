/**
 * 副業や兼業の相手の会社で、通算して時間外と休日労働になった時間の、本人の申告。月ごとに持つ
 * 時間外と休日労働の合計の月100時間未満と、2から6か月の平均80時間以内は、事業場が違っても通算して見る。
 * 管理モデル（C-09）を使わない人のための、原則的な方法の申告。割増賃金の計算は変えない（AIの判断）。
 * 根拠：労働基準法第38条第1項、第36条第6項。要件 C-11、AC-C37、L-56
 */
export type OtherEmployerHours = Readonly<{
  /** 申告した月。年-月 */
  month: string;
  /** 相手の会社で、通算して時間外と休日労働になった時間（分） */
  minutes: number;
}>;

const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/;

/** 申告の問題。無い時は undefined */
export function otherEmployerHoursProblemOf(
  list: readonly OtherEmployerHours[] | undefined,
): string | undefined {
  if (list === undefined) return undefined;
  if (list.some((h) => !monthPattern.test(h.month))) {
    return "ほかの会社の時間の月は、年-月で入れてください。";
  }
  if (new Set(list.map((h) => h.month)).size !== list.length) {
    return "ほかの会社の時間は、1つの月に1件だけ入れてください。";
  }
  if (list.some((h) => !Number.isInteger(h.minutes) || h.minutes < 0)) {
    return "ほかの会社の時間は、0以上で入れてください。";
  }
  return undefined;
}

/** その月の申告の時間（分）。無い時は0 */
export const otherEmployerMinutesIn = (
  list: readonly OtherEmployerHours[] | undefined,
  month: string,
) => list?.find((h) => h.month === month)?.minutes ?? 0;

/** 監査ログの説明 */
export const describeOtherEmployerHours = (
  list: readonly OtherEmployerHours[] | undefined,
) =>
  list
    ?.map((h) => `${h.month}は${Math.round((h.minutes / 60) * 100) / 100}時間`)
    .join("・") || "なし";
