import { isDateText } from "./business-date";

/** 始まりと終わりの日のある期間。終わりの日が無い時は、終わりを決めていない */
export type DatePeriod = Readonly<{
  from: string;
  until?: string | undefined;
}>;

/** 期間が、first から last の日と1日でも重なるか */
export const overlapsDays = (
  { from, until }: DatePeriod,
  first: string,
  last: string,
) => from <= last && (until === undefined || first <= until);

/** 期間の誤り。日付の形、始まりと終わりの順、期間の重なりを確かめる。誤りが無ければ undefined */
export function periodProblemOf(
  periods: readonly DatePeriod[] | undefined,
  label: string,
): string | undefined {
  if (periods === undefined) return undefined;
  for (const period of periods) {
    if (!isDateText(period.from)) {
      return `${label}の始まりの日を年-月-日で入れてください。`;
    }
    if (period.until !== undefined && !isDateText(period.until)) {
      return `${label}の終わりの日は年-月-日で入れるか、空にしてください。`;
    }
    if (period.until !== undefined && period.until < period.from) {
      return `${label}の終わりの日（${period.until}）は、始まりの日（${period.from}）より後にしてください。`;
    }
  }
  const sorted = periods.toSorted((a, b) => a.from.localeCompare(b.from));
  for (let i = 1; i < sorted.length; i += 1) {
    const before = sorted[i - 1]!;
    const after = sorted[i]!;
    if (before.until === undefined || after.from <= before.until) {
      return `${label}の期間が重なっています（${before.from}からと、${after.from}から）。`;
    }
  }
  return undefined;
}

export const describePeriod = ({ from, until }: DatePeriod) =>
  `${from}から${until ?? ""}`;
