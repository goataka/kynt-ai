import { fromBusinessDateTime } from "./business-date";
import { annualDaysOf, isHalfDay, LeaveUnit, type LeaveDetail } from "./leave";
import { PunchKind, type Punch } from "./punch";
import { intersect, minutesOf, splitIntervals } from "./work-intervals";
import { hasSetHours, overnightSpanOf, type WorkStyle } from "./work-style";

/**
 * 半休と時間単位の休みの日に、休むはずの時間も働いたかの見方。不具合 D-112、受け入れ基準 AC-E52
 * 休む側と休まない側の境の時刻は、会社ごとに違い、このアプリは持たない。どの時刻に働いたかではなく、所定の時間帯の中で働いた長さで見る
 */

export type RestUnit = Pick<LeaveDetail, "unit" | "hours" | "dayHours">;

/** その日の休みを合わせた、休むはずの分。半休は所定の半分 */
const restMinutesOf = (units: readonly RestUnit[], scheduledMinutes: number) =>
  units.reduce(
    (sum, { unit, hours }) =>
      sum +
      (unit === LeaveUnit.hours
        ? (hours ?? 0) * 60
        : isHalfDay(unit)
          ? scheduledMinutes / 2
          : scheduledMinutes),
    0,
  );

/** その日の休みを合わせると、1日の休みになるか。全日のほか、午前と午後の半休、半休と時間単位の組み合わせがある */
export const isWholeDayRest = (
  units: readonly RestUnit[],
  scheduledMinutes: number,
) =>
  units.length > 0 &&
  (units.reduce((sum, unit) => sum + annualDaysOf(unit), 0) >= 1 ||
    (scheduledMinutes > 0 &&
      restMinutesOf(units, scheduledMinutes) >= scheduledMinutes));

/** 中抜けの区間。中抜けの開始（away の付いた休憩の開始）から、次の打刻まで */
const awayIntervalsOf = (shift: readonly Punch[]) =>
  splitIntervals(
    shift.map((punch) =>
      // 中抜けだけを取り出すため、ふつうの休憩の開始は、ほかの打刻として読む
      punch.kind === PunchKind.breakStart && punch.away !== true
        ? { ...punch, kind: PunchKind.clockOut }
        : punch,
    ),
  ).rest;

/**
 * 所定の時間帯の中で、休むはずの時間の半分より多く働いたか
 * - 所定の始業から終業までの中で働いた分だけを見る。早く来た分と、終業の後の残業は入れない
 * - 所定の休憩より、勤務の間の休憩が短い時は、足りない分を引く。1時間の休みを終業の前に取り、昼の休憩を打刻しなかった人を、働いたと見ないため
 * - 半分までは出さない。午前が3時間、午後が5時間のような会社で、午前半休を取って午後だけ働いた人に出さないため
 * - 始業と終業の決まっていない人は、休むはずの時間帯が決まらないので見ない
 */
export function workedThroughRest({
  date,
  punches,
  style,
  units,
}: Readonly<{
  date: string;
  /** その日と、前と後の日の勤務の打刻。勤務ごとに分ける */
  punches: readonly (readonly Punch[])[];
  style: WorkStyle;
  units: readonly RestUnit[];
}>): boolean {
  const { startTime, endTime, scheduledMinutes } = style;
  if (
    !hasSetHours(style.kind) ||
    startTime === undefined ||
    endTime === undefined
  ) {
    return false;
  }
  const span = overnightSpanOf(startTime, endTime);
  const start = Date.parse(fromBusinessDateTime(`${date}T${startTime}`));
  const scheduled = [{ start, end: start + span * 60_000 }];
  const work = intersect(
    punches.flatMap((shift) => splitIntervals(shift).work),
    scheduled,
  );
  const workMinutes = minutesOf(work);
  // 昼に退勤して、また出勤した時の間も、休憩として見る。中抜けは、時間単位の休みのことがあるので、休憩と見ない
  const present =
    work.length === 0
      ? []
      : [
          {
            start: Math.min(...work.map((i) => i.start)),
            end: Math.max(...work.map((i) => i.end)),
          },
        ];
  const away = minutesOf(intersect(punches.flatMap(awayIntervalsOf), present));
  const breakMinutes = minutesOf(present) - workMinutes - away;
  const missingBreak = Math.max(0, span - scheduledMinutes - breakMinutes);
  return (
    workMinutes - missingBreak >
    scheduledMinutes - restMinutesOf(units, scheduledMinutes) / 2
  );
}
