import { addDays, DayType, weekStartOf } from "./calendar";
import { RequestKind, RequestStatus, type AttendanceRequest } from "./request";

/**
 * 振替休日と代休。要件 D-09、法令と機能の対応表の L-16
 * 振替：就業規則の休日を、事前に別の出勤日と入れ替える。元の休日は出勤日になり、休日労働にならない
 * 代休：休日に働いた後で、代わりに休む。休日労働の事実は残る
 * 昭22.11.27 基発401号、昭23.4.19 基収1397号、昭63.3.14 基発150号
 */

/** 振替。元の休日（holiday）を出勤日にし、休みにする出勤日（workday）を元の休日の区分にする */
export type HolidaySwap = Readonly<{ holiday: string; workday: string }>;

const isLive = (request: AttendanceRequest) =>
  request.status === RequestStatus.approved ||
  request.status === RequestStatus.pending;

/** 承認された振替。承認は元の休日の0時より前しかできないので、承認済みはすべて効く */
export function holidaySwapsOf(
  requests: readonly AttendanceRequest[],
): HolidaySwap[] {
  return requests.flatMap((r) =>
    r.kind === RequestKind.holidaySwap &&
    r.status === RequestStatus.approved &&
    r.swapDate !== undefined
      ? [{ holiday: r.targetDate, workday: r.swapDate }]
      : [],
  );
}

/**
 * 振替の前の区分に振替を重ねた、人ごとの日の区分。振替の無い人の区分は振替の前のまま
 * 振替の前の区分は会社の暦。1か月単位の変形の人は、シフトの割り当てを重ねたもの（variableDayTypeOf）
 */
export function personalDayTypeOf(
  calendarDayTypeOf: (date: string) => DayType,
  swaps: readonly HolidaySwap[],
) {
  return (date: string): DayType => {
    if (swaps.some((s) => s.holiday === date)) return DayType.workday;
    const swap = swaps.find((s) => s.workday === date);
    return calendarDayTypeOf(swap ? swap.holiday : date);
  };
}

/** その日の週（日曜から土曜）に、休日が1日も無ければ週の初めの日を返す。労働基準法第35条 */
export function weekWithoutHoliday(
  date: string,
  dayTypeOf: (date: string) => DayType,
) {
  const first = weekStartOf(date);
  const week = Array.from({ length: 7 }, (_, i) => addDays(first, i));
  return week.some((d) => dayTypeOf(d) !== DayType.workday) ? undefined : first;
}

/** 承認待ちか承認済みの振替で、その日を元の休日か休みにする日にしているもの */
export function swapOn(date: string, requests: readonly AttendanceRequest[]) {
  return requests.find(
    (r) =>
      r.kind === RequestKind.holidaySwap &&
      isLive(r) &&
      (r.targetDate === date || r.swapDate === date),
  );
}

/** 承認待ちか承認済みの、その休日出勤を元にした代休 */
export function compensatoryLeaveFor(
  sourceRequestId: string,
  requests: readonly AttendanceRequest[],
) {
  return requests.find(
    (r) =>
      r.kind === RequestKind.compensatoryLeave &&
      isLive(r) &&
      r.sourceRequestId === sourceRequestId,
  );
}

/** 代休を取れる、承認された休日出勤。代休がまだ無いもの */
export function compensatorySourcesOf(requests: readonly AttendanceRequest[]) {
  return requests.filter(
    (r) =>
      r.kind === RequestKind.holidayWork &&
      r.status === RequestStatus.approved &&
      compensatoryLeaveFor(r.id, requests) === undefined,
  );
}

export const DayNote = {
  swappedWorkday: "swappedWorkday",
  swappedHoliday: "swappedHoliday",
  compensatoryLeave: "compensatoryLeave",
} as const;

export type DayNote = (typeof DayNote)[keyof typeof DayNote];

export const dayNoteLabels: Readonly<Record<DayNote, string>> = {
  swappedWorkday: "振替で出勤日",
  swappedHoliday: "振替で休日",
  compensatoryLeave: "代休",
};

/** 承認された代休の日か。AC-D21 */
export function isCompensatoryLeaveOn(
  date: string,
  requests: readonly AttendanceRequest[],
): boolean {
  return requests.some(
    (r) =>
      r.kind === RequestKind.compensatoryLeave &&
      r.status === RequestStatus.approved &&
      r.targetDate === date,
  );
}

/** 勤務表の日の区分に添える印。承認された振替と代休だけ */
export function dayNoteOf(
  date: string,
  requests: readonly AttendanceRequest[],
): DayNote | undefined {
  const swaps = holidaySwapsOf(requests);
  if (swaps.some((s) => s.holiday === date)) return DayNote.swappedWorkday;
  if (swaps.some((s) => s.workday === date)) return DayNote.swappedHoliday;
  return isCompensatoryLeaveOn(date, requests)
    ? DayNote.compensatoryLeave
    : undefined;
}
