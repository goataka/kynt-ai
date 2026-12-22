import { closingPeriodOf } from "../domain/closing";
import type { Employee } from "../domain/employee";
import { pcGapLabel } from "../domain/pc-log";
import { RequestKind, RequestStatus } from "../domain/request";
import type { Dependencies } from "./dependencies";
import { attentionByDateOf } from "./timesheet";

/*
 * 打刻の修正が多い人と、打刻と申告やパソコンの記録の違いが大きい人の一覧。要件 I-05、受け入れ基準 AC-I08
 * 労働時間の適正な把握のためのガイドライン 4(3)：自己申告と客観的な記録の乖離を調べて補正する（対応表の L-32）
 * 利用者：監査とシステム管理者（U-23）。1人ずつ勤務表を開かずに、調べる人の当たりを付ける
 */
export type CorrectionRankingRow = Readonly<{
  employee: Employee;
  /** その月の分の期間に、承認された打刻修正の件数 */
  corrections: number;
  /** 残業や休日出勤の申請と、打刻の時間が30分以上違う日と、申請が無いまま30分以上働いた日の数 */
  discrepancyDays: number;
  /** パソコンの記録と打刻が30分以上違う日の数 */
  pcGapDays: number;
}>;

const isDiscrepancy = (flag: string) =>
  flag.startsWith("申請より") || flag.endsWith("の申請なし");

/** その月の分の一覧。どれか1つでもある人だけを、合計の多い順に出す */
export function correctionRankingOf(
  dependencies: Dependencies,
  month: string,
): CorrectionRankingRow[] {
  const { closingDay } = dependencies.repositories.settings.get();
  const period = closingPeriodOf(month, closingDay);
  const approvedCorrections = dependencies.repositories.requests
    .list()
    .filter(
      (r) =>
        r.kind === RequestKind.punchCorrection &&
        r.status === RequestStatus.approved &&
        r.targetDate >= period.first &&
        r.targetDate <= period.last,
    );
  return dependencies.repositories.employees
    .list()
    .flatMap((employee) => {
      const days = [
        ...attentionByDateOf(dependencies, employee, month).values(),
      ];
      const row = {
        employee,
        corrections: approvedCorrections.filter(
          (r) => r.applicantId === employee.id,
        ).length,
        discrepancyDays: days.filter((flags) => flags.some(isDiscrepancy))
          .length,
        pcGapDays: days.filter((flags) =>
          flags.some((flag) => flag.startsWith(pcGapLabel)),
        ).length,
      };
      return row.corrections + row.discrepancyDays + row.pcGapDays > 0
        ? [row]
        : [];
    })
    .toSorted(
      (a, b) =>
        b.corrections +
          b.discrepancyDays +
          b.pcGapDays -
          (a.corrections + a.discrepancyDays + a.pcGapDays) ||
        a.employee.id.localeCompare(b.employee.id),
    );
}
