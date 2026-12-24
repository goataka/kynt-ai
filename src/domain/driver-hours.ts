import type { Employee } from "./employee";
import { PunchKind, type Punch } from "./punch";

/**
 * トラックの運転者の拘束時間と休息期間（自動車運転者の労働時間等の改善のための基準、令和6年4月1日から）
 * 利用者：運送の会社の人事・労務と経営者、運転者本人。上限を超えた日に、月末まで気づけない（U-60）
 * 打刻から分かる拘束時間（出勤から退勤まで、休憩を含む）と、休息期間（退勤から次の出勤まで）だけを見る
 * 運転時間と連続運転時間は運行の記録が要るため見ない。長距離の特例、休息期間の分割、2人乗務、隔日勤務、フェリーの特例は扱わない
 * 告示の「1日」は始業から24時間だが、勤務の日（出勤した日）ごとに見る（暫定）
 * 要件 F-17、受け入れ基準 AC-F39、AC-F40、対応表の L-52。出典は厚生労働省「トラック運転者の改善基準告示」
 */

/** 1日の拘束時間の上限。延長しても15時間まで */
export const driverDailyBindingMaxMinutes = 15 * 60;
/** 休息期間の下限。継続11時間以上を基本とし、9時間を下回らない */
export const driverRestMinMinutes = 9 * 60;
/** 1か月の拘束時間。原則284時間 */
export const driverMonthlyBindingMinutes = 284 * 60;
/** 1か月の拘束時間。労使協定で、年6か月まで310時間 */
export const driverMonthlyBindingAgreementMinutes = 310 * 60;

/** 勤務表の要確認の印 */
export const driverBindingLabel = "拘束15時間超";
export const driverRestLabel = "休息9時間未満";

const minutesBetween = (from: string, to: string) =>
  Math.floor((Date.parse(to) - Date.parse(from)) / 60_000);

/** その日の拘束時間（最初の出勤から最後の退勤まで、分）。退勤が無い日は undefined */
export function bindingMinutesOf(
  punches: readonly Punch[],
): number | undefined {
  const clockIn = punches.find((p) => p.kind === PunchKind.clockIn);
  const clockOut = punches.findLast((p) => p.kind === PunchKind.clockOut);
  if (!clockIn || !clockOut) return undefined;
  const minutes = minutesBetween(clockIn.punchedAt, clockOut.punchedAt);
  return minutes >= 0 ? minutes : undefined;
}

/**
 * 日ごとの、改善基準告示に当たる印。拘束時間が15時間を超えた日と、前の退勤からの休息期間が9時間に足りない日
 * punchesByDate は勤務の日ごとの打刻（groupByWorkDate の結果）。前の月の勤務も含めて渡すと、月の初日の休息も測れる
 */
export function driverDayProblemsOf(
  punchesByDate: ReadonlyMap<string, readonly Punch[]>,
): Map<string, string[]> {
  const problems = new Map<string, string[]>();
  const add = (date: string, label: string) =>
    problems.set(date, [...(problems.get(date) ?? []), label]);
  let lastClockOut: string | undefined;
  for (const date of [...punchesByDate.keys()].sort()) {
    const punches = punchesByDate.get(date) ?? [];
    const clockIn = punches.find((p) => p.kind === PunchKind.clockIn);
    if (clockIn && lastClockOut !== undefined) {
      const rest = minutesBetween(lastClockOut, clockIn.punchedAt);
      if (rest >= 0 && rest < driverRestMinMinutes) add(date, driverRestLabel);
    }
    const binding = bindingMinutesOf(punches);
    if (binding !== undefined && binding > driverDailyBindingMaxMinutes)
      add(date, driverBindingLabel);
    const clockOut = punches.findLast((p) => p.kind === PunchKind.clockOut);
    if (clockOut) lastClockOut = clockOut.punchedAt;
  }
  return problems;
}

/** 期間の日の拘束時間の合計（分） */
export function monthlyBindingMinutesOf(
  punchesByDate: ReadonlyMap<string, readonly Punch[]>,
  isInPeriod: (date: string) => boolean,
): number {
  let total = 0;
  for (const [date, punches] of punchesByDate) {
    if (!isInPeriod(date)) continue;
    total += bindingMinutesOf(punches) ?? 0;
  }
  return total;
}

/** 1か月の拘束時間の見方。原則の284時間、協定での310時間と比べる */
export function monthlyBindingStatusOf(minutes: number) {
  if (minutes > driverMonthlyBindingAgreementMinutes)
    return "協定で延ばせる310時間を超えています";
  if (minutes > driverMonthlyBindingMinutes)
    return "原則の284時間を超えています。労使協定で310時間まで延ばせるのは年6か月までです";
  return "原則の284時間の中です";
}

/**
 * 拘束時間と休息期間を見る人か。トラックの運転者だけ。
 * バスとタクシーは1か月の拘束時間などの基準が違うため、トラックの基準で比べない。AC-F41
 */
export function isTruckDriver(
  employee: Pick<Employee, "driver" | "driverVehicle">,
): boolean {
  return employee.driver === true && employee.driverVehicle === "truck";
}
