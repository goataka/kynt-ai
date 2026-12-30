import { RequestStatus, type AttendanceRequest } from "../domain/request";

/** たたまずに出す件数 */
const shownCount = 10;

/**
 * 自分の申請を、新しく出した順に並べ、前の申請を分ける（新-98、AC-D36）
 * 承認待ちは取り消せるので、いくつ前でもたたまない
 * 計画的付与などで同じ時に何件もできた申請は、対象の日の新しい順に並べる
 */
export function ownRequestsOf(requests: readonly AttendanceRequest[]) {
  const sorted = [...requests].sort(
    (a, b) =>
      b.requestedAt.localeCompare(a.requestedAt) ||
      b.targetDate.localeCompare(a.targetDate),
  );
  const isShown = (r: AttendanceRequest, index: number) =>
    index < shownCount || r.status === RequestStatus.pending;
  return {
    shown: sorted.filter(isShown),
    older: sorted.filter((r, index) => !isShown(r, index)),
  };
}
