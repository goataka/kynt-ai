/**
 * 短時間で働く人の社会保険（健康保険と厚生年金保険）の適用の見込み。
 * 実際の労働時間が連続する2か月で週20時間以上になり、引き続き同じ状態が続くか見込まれる時は、3か月目の初日に加入する。
 * 雇用の期間（2か月以内の期間を定めた人でない）、学生でないこと、会社の規模（特定適用事業所か）は、会社が確かめる（この関数では見ない）。
 * 根拠：健康保険法第3条、厚生年金保険法第12条、日本年金機構「短時間労働者に対する健康保険・厚生年金保険の適用の拡大」と年金Q&A。要件 F-16、AC-F36、L-60
 */
export const shortTimeWeeklyMinutes = 20 * 60;

/** 1か月の労働時間から、週の労働時間（分）を出す。日本年金機構のQ&Aのとおり、1か月の時間を12分の52で割る */
export const weeklyMinutesOfMonth = (monthlyMinutes: number) =>
  Math.floor((monthlyMinutes * 12) / 52);

/** 連続する2か月で、どちらも週20時間以上か。monthlyMinutes は古い順で、少なくとも2か月分 */
export const isSocialInsuranceProspect = (monthlyMinutes: readonly number[]) =>
  monthlyMinutes.length >= 2 &&
  monthlyMinutes
    .slice(-2)
    .every(
      (minutes) => weeklyMinutesOfMonth(minutes) >= shortTimeWeeklyMinutes,
    );
