import type { EmployeeId } from "../domain/employee";
import { monthOfDate } from "../domain/closing";
import { CloseStage } from "../domain/monthly-close";
import { RequestStatus, type AttendanceRequest } from "../domain/request";
import type { Dependencies } from "./dependencies";
import { closeStageOf } from "./monthly-close";

/** 差し戻しを知らせる日数。出し直しは、その月の締めまでに要る */
const noticeDays = 31;

/**
 * 差し戻された後に出し直した申請。「直して出し直す」から出したものは、日や種類を直していても、元の申請の出し直しに数える（AC-D38）
 * ほかは、同じ日の同じ種類の申請1件を、差し戻された1件だけの出し直しに数える
 * 出勤と退勤を両方打ち忘れて2件差し戻された時に、1件の出し直しで両方が済んだことにしない（#705 のレビュー）
 * 中身は比べない。全日の休暇を半休に変えて出し直すこともあるため
 */
function answeredIds(mine: readonly AttendanceRequest[]) {
  // 出し直しを自分で取り消したら、出し直していないのと同じ
  const byRequested = mine
    .filter((r) => r.status !== RequestStatus.withdrawn)
    .sort((a, b) => Date.parse(a.requestedAt) - Date.parse(b.requestedAt));
  const returned = mine
    .filter((r) => r.status === RequestStatus.returned && r.decidedAt)
    .sort((a, b) => Date.parse(a.decidedAt!) - Date.parse(b.decidedAt!));
  const answered = new Set(byRequested.flatMap((r) => r.resubmitsId ?? []));
  for (const next of byRequested) {
    if (next.resubmitsId !== undefined) continue;
    const first = returned.find(
      (r) =>
        !answered.has(r.id) &&
        r.id !== next.id &&
        r.kind === next.kind &&
        r.targetDate === next.targetDate &&
        Date.parse(next.requestedAt) >= Date.parse(r.decidedAt!),
    );
    if (first) answered.add(first.id);
  }
  return answered;
}

/**
 * 本人がまだ直していない、差し戻された申請（新-99、AC-D37）
 * 利用者：従業員。差し戻されたことに気づかないまま、休暇や打刻修正が勤務表に入らずに月を確定するのを防ぐ
 *
 * 出し直さないと決めた人に出し続けないよう、次のどれかで外す
 * - 「直して出し直す」から出したか、同じ日の同じ種類の申請を、差し戻しの後に出した（1件につき1件）
 * - その日の月を、本人が確定した
 * - 差し戻されてから31日が過ぎた
 */
export function returnedRequestsToFix(
  dependencies: Dependencies,
  employeeId: EmployeeId,
) {
  const mine = dependencies.repositories.requests
    .list()
    .filter((r) => r.applicantId === employeeId);
  const { closingDay } = dependencies.repositories.settings.get();
  const since = dependencies.now().getTime() - noticeDays * 24 * 60 * 60 * 1000;
  const answered = answeredIds(mine);
  return mine.filter((r) => {
    if (r.status !== RequestStatus.returned || r.decidedAt === undefined)
      return false;
    const decidedAt = Date.parse(r.decidedAt);
    return (
      decidedAt >= since &&
      closeStageOf(
        dependencies,
        employeeId,
        monthOfDate(r.targetDate, closingDay),
      ) === CloseStage.open &&
      !answered.has(r.id)
    );
  });
}
