import { isDateText } from "./business-date";

/**
 * 休業と休職の種類。要件 E-09、受け入れ基準 AC-E24、AC-E25
 * 育児休業と介護休業は、年次有給休暇の出勤率で出勤とみなす期間（労働基準法第39条第10項）。休職などは会社の規則による
 */
export const AbsenceKind = {
  childcare: "childcare",
  familyCare: "familyCare",
  leaveOfAbsence: "leaveOfAbsence",
  other: "other",
} as const;
export type AbsenceKind = (typeof AbsenceKind)[keyof typeof AbsenceKind];

export const absenceKindLabels: Readonly<Record<AbsenceKind, string>> = {
  childcare: "育児休業",
  familyCare: "介護休業",
  leaveOfAbsence: "休職",
  other: "その他の休業",
};

/** 休業や休職の期間。終わりの日が無い時は、終わりを決めていない */
export type AbsencePeriod = Readonly<{
  kind: AbsenceKind;
  from: string;
  until?: string | undefined;
}>;

const isKind = (kind: unknown): kind is AbsenceKind =>
  Object.values(AbsenceKind).includes(kind as AbsenceKind);

/** その日に当たる休業や休職の期間。無い時は undefined */
export function absenceOn(
  periods: readonly AbsencePeriod[] | undefined,
  date: string,
): AbsencePeriod | undefined {
  return periods?.find(
    ({ from, until }) => from <= date && (until === undefined || date <= until),
  );
}

/** 休業や休職の期間の誤り。種類、日付の形、始まりと終わりの順、期間の重なりを確かめる。誤りが無ければ undefined */
export function absenceProblemOf(
  periods: readonly AbsencePeriod[] | undefined,
): string | undefined {
  if (periods === undefined) return undefined;
  for (const period of periods) {
    if (!isKind(period.kind)) return "休業や休職の種類を選んでください。";
    if (!isDateText(period.from)) {
      return "休業や休職の始まりの日を年-月-日で入れてください。";
    }
    if (period.until !== undefined && !isDateText(period.until)) {
      return "休業や休職の終わりの日は年-月-日で入れるか、空にしてください。";
    }
    if (period.until !== undefined && period.until < period.from) {
      return `休業や休職の終わりの日（${period.until}）は、始まりの日（${period.from}）より後にしてください。`;
    }
  }
  const sorted = periods.toSorted((a, b) => a.from.localeCompare(b.from));
  for (let i = 1; i < sorted.length; i += 1) {
    const before = sorted[i - 1]!;
    const after = sorted[i]!;
    if (before.until === undefined || after.from <= before.until) {
      return `休業や休職の期間が重なっています（${before.from}からと、${after.from}から）。`;
    }
  }
  return undefined;
}

/** 監査ログと画面で読む文。例：育児休業 2027-01-01から2027-03-31 */
export function describeAbsence({ kind, from, until }: AbsencePeriod) {
  return `${absenceKindLabels[kind]} ${from}から${until ?? ""}`;
}
