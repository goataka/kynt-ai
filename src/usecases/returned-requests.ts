import type { EmployeeId } from "../domain/employee";
import { monthOfDate } from "../domain/closing";
import { CloseStage } from "../domain/monthly-close";
import { RequestStatus } from "../domain/request";
import type { Dependencies } from "./dependencies";
import { closeStageOf } from "./monthly-close";

/** 差し戻しを知らせる日数。出し直しは、その月の締めまでに要る */
const noticeDays = 31;

/**
 * 本人がまだ直していない、差し戻された申請（新-99、AC-D37）
 * 利用者：従業員。差し戻されたことに気づかないまま、休暇や打刻修正が勤務表に入らずに月を確定するのを防ぐ
 *
 * 出し直さないと決めた人に出し続けないよう、次のどれかで外す
 * - 同じ日の同じ種類の申請を、差し戻しの後に出した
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
      !mine.some(
        (next) =>
          next.id !== r.id &&
          next.kind === r.kind &&
          next.targetDate === r.targetDate &&
          Date.parse(next.requestedAt) >= decidedAt,
      )
    );
  });
}
