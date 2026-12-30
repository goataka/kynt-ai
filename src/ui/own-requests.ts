import { RequestStatus, type AttendanceRequest } from "../domain/request";

/** たたまずに出す件数 */
const shownCount = 10;
/** 差し戻された申請を、たたまずに残す日数。出し直しは、次の締めまでに要る */
const returnedDays = 31;

/**
 * 自分の申請を、新しく出した順に並べ、前の申請を分ける（新-98、AC-D36）
 * 承認待ちは取り消せるので、いくつ前でもたたまない
 * 差し戻された申請は、本人が直して出し直すので、差し戻されてから31日の間はたたまない。いつまでも残すと、古いものがたまる
 * 計画的付与などで同じ時に何件もできた申請は、対象の日の新しい順に並べる
 */
export function ownRequestsOf(
  requests: readonly AttendanceRequest[],
  now: Date,
) {
  const returnedAfter = now.getTime() - returnedDays * 24 * 60 * 60 * 1000;
  const sorted = [...requests].sort(
    (a, b) =>
      b.requestedAt.localeCompare(a.requestedAt) ||
      b.targetDate.localeCompare(a.targetDate),
  );
  const isShown = (r: AttendanceRequest, index: number) =>
    index < shownCount ||
    r.status === RequestStatus.pending ||
    (r.status === RequestStatus.returned &&
      Date.parse(r.decidedAt ?? r.requestedAt) >= returnedAfter);
  return {
    shown: sorted.filter(isShown),
    older: sorted.filter((r, index) => !isShown(r, index)),
  };
}
