import { fromBusinessDateTime } from "./business-date";
import { DayType } from "./calendar";
import { PunchKind, type Punch } from "./punch";
import { overnightSpanOf, WorkStyleKind, type WorkStyle } from "./work-style";

/**
 * 遅刻、早退、欠勤。要件 A-10、受け入れ基準 AC-A01 から AC-A07
 * 給与の控除の元にする。控除の金額は計算しない（割増賃金の金額と同じく範囲の外）
 */
export type DayTardiness = Readonly<{
  /** 遅刻の分。始業の時刻より後に出勤した分 */
  lateMinutes: number;
  /** 早退の分。終業の時刻より前に退勤した分 */
  earlyMinutes: number;
  /** 欠勤。過ぎた出勤日に、打刻も休暇も無く、本人か上長、人事・労務が欠勤と決めた日。AC-A17 */
  absent: boolean;
  /** 記録なし。過ぎた出勤日に、打刻も休暇も無く、まだ欠勤と決めていない日。打刻を忘れた日もあるので、欠勤に数えない。AC-A03 */
  noRecord: boolean;
}>;

export const noTardiness: DayTardiness = {
  lateMinutes: 0,
  earlyMinutes: 0,
  absent: false,
  noRecord: false,
};

export type TardinessTotals = Readonly<{
  lateCount: number;
  lateMinutes: number;
  earlyCount: number;
  earlyMinutes: number;
  absentDays: number;
  /** 記録なしの日の数。欠勤日数には入れない */
  noRecordDays: number;
}>;

/**
 * 遅刻と早退を判定する始業と終業（HH:mm）
 * 固定時間は勤務形態の始業と終業、シフトは割り当てたパターン、フレックスはコアタイム
 * コアタイムの無いフレックス、裁量労働、管理監督者は、時刻を自分で決めるので判定しない（AC-A06）
 */
export function expectedHoursOf(
  style: WorkStyle,
): Readonly<{ start: string; end: string }> | undefined {
  switch (style.kind) {
    case WorkStyleKind.fixed:
    case WorkStyleKind.shift:
      return style.startTime && style.endTime
        ? { start: style.startTime, end: style.endTime }
        : undefined;
    case WorkStyleKind.flex:
      return style.coreStartTime && style.coreEndTime
        ? { start: style.coreStartTime, end: style.coreEndTime }
        : undefined;
    default:
      return undefined;
  }
}

export type TardinessInput = Readonly<{
  date: string;
  dayType: DayType;
  /** その日の勤務の打刻（承認された打刻修正を重ねたもの） */
  punches: readonly Punch[];
  /** その日の勤務形態。シフトの人は割り当てたパターンを重ねたもの */
  style: WorkStyle;
  /** シフトの人で、その日にパターンを割り当てたか */
  hasShiftPattern: boolean;
  /** その日に承認された休暇があるか。全日でも半日でも */
  hasLeave: boolean;
  /** 今日の日付（日本の日付） */
  today: string;
  /** 本人か上長、人事・労務が、その日を欠勤と決めたか。AC-A17 */
  decidedAbsent?: boolean | undefined;
}>;

const minutesBetween = (from: number, to: number) =>
  Math.floor((to - from) / 60_000);

/**
 * 1日の遅刻、早退、欠勤
 * - 出勤日だけを見る。シフトの人は割り当てがある日を出勤日とする（AC-A05）
 * - 休暇の日は遅刻と早退を判定しない。半日休暇で遅く出勤した日を遅刻にしないため（AC-A04）
 * - 欠勤は今日より前の、打刻が1つも無い日だけ（勤務表の記録なしと同じ）。休暇の日は、半日でも欠勤にしない（AC-A03）。暫定：半日休暇で残りを休んだ日は欠勤に数えない
 * - 管理監督者は判定しない。時刻を自分で決め、欠勤の控除の考え方も違うため
 */
export function tardinessOf(input: TardinessInput): DayTardiness {
  const { style } = input;
  if (style.kind === WorkStyleKind.manager) return noTardiness;
  const isWorkday =
    style.kind === WorkStyleKind.shift
      ? input.hasShiftPattern
      : input.dayType === DayType.workday;
  if (!isWorkday) return noTardiness;
  const clockIn = input.punches.find((p) => p.kind === PunchKind.clockIn);
  if (!clockIn) {
    // 欠勤は、打刻が1つも無い日（勤務表の記録なし）だけ。退勤だけある日は出勤の打刻漏れで、働いた日を控除に回さない。D-054、AC-A14
    // 打刻を忘れただけの日もあるので、人が欠勤と決めた日だけを欠勤に数える。AC-A17
    const unrecorded =
      !input.hasLeave && input.date < input.today && input.punches.length === 0;
    const decided = input.decidedAbsent === true;
    return {
      ...noTardiness,
      absent: unrecorded && decided,
      noRecord: unrecorded && !decided,
    };
  }
  const hours = expectedHoursOf(style);
  if (!hours || input.hasLeave) return noTardiness;
  const start = Date.parse(
    fromBusinessDateTime(`${input.date}T${hours.start}`),
  );
  const end = start + overnightSpanOf(hours.start, hours.end) * 60_000;
  const clockOut = input.punches.findLast((p) => p.kind === PunchKind.clockOut);
  return {
    lateMinutes: Math.max(
      0,
      minutesBetween(start, Date.parse(clockIn.punchedAt)),
    ),
    earlyMinutes: clockOut
      ? Math.max(0, minutesBetween(Date.parse(clockOut.punchedAt), end))
      : 0,
    absent: false,
    noRecord: false,
  };
}

/** 回数と時間が無い時の月の合計 */
export const noTardinessTotals: TardinessTotals = {
  lateCount: 0,
  lateMinutes: 0,
  earlyCount: 0,
  earlyMinutes: 0,
  absentDays: 0,
  noRecordDays: 0,
};

/** 月の回数と時間 */
export function totalTardiness(days: readonly DayTardiness[]): TardinessTotals {
  return {
    lateCount: days.filter((d) => d.lateMinutes > 0).length,
    lateMinutes: days.reduce((sum, d) => sum + d.lateMinutes, 0),
    earlyCount: days.filter((d) => d.earlyMinutes > 0).length,
    earlyMinutes: days.reduce((sum, d) => sum + d.earlyMinutes, 0),
    absentDays: days.filter((d) => d.absent).length,
    noRecordDays: days.filter((d) => d.noRecord).length,
  };
}

/**
 * 勤務表の状態の欄に出す印。欠勤の日は、勤務表がすでに「記録なし」を出すので、ここでは出さない
 * （打刻のし忘れか欠勤かは、人が確かめて決めるため。月の欠勤日数には数える）
 */
export function tardinessLabelsOf(
  day: DayTardiness,
  kind?: WorkStyleKind,
): string[] {
  const words = tardinessWordsOf(kind);
  return [
    day.lateMinutes > 0 ? `${words.late}${day.lateMinutes}分` : undefined,
    day.earlyMinutes > 0 ? `${words.early}${day.earlyMinutes}分` : undefined,
    // 欠勤と決めた日。記録なしの日は、勤務表がすでに「記録なし」を出す。新-77、AC-A17
    day.absent ? "欠勤" : undefined,
  ].filter((label) => label !== undefined);
}

/**
 * 遅刻と早退の呼び方。フレックスの人は、コアタイムに遅れた出勤と、コアタイムの途中の退勤として出す
 * フレックスは清算期間の総労働時間で精算し、給与向けのCSVでは遅刻と早退を0にしているので、控除の元に見えないようにする（D-070、AC-A16）
 */
export function tardinessWordsOf(kind?: WorkStyleKind) {
  return kind === WorkStyleKind.flex
    ? { late: "コアタイムに遅れて出勤", early: "コアタイムの途中で退勤" }
    : { late: "遅刻", early: "早退" };
}
