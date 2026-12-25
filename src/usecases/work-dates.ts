import { closingPeriodOf } from "../domain/closing";
import { CloseStage } from "../domain/monthly-close";
import type { Punch } from "../domain/punch";
import { groupByWorkDate } from "../domain/work-time";
import type { Dependencies } from "./dependencies";

/**
 * 本人の確定、上長の承認、締めの済んだ月のうち、いちばん後の月の期間の最後の日。無ければ undefined
 * 勤務の日の分け方を変えた（D-065）時に、これらの月の集計を変えないために使う
 */
export function finalizedUntilOf(
  dependencies: Dependencies,
  employeeId: string,
): string | undefined {
  const { closingDay } = dependencies.repositories.settings.get();
  return dependencies.repositories.monthlyCloses
    .list()
    .filter(
      (close) =>
        close.employeeId === employeeId && close.stage !== CloseStage.open,
    )
    .map(({ month }) => closingPeriodOf(month, closingDay).last)
    .toSorted()
    .at(-1);
}

/** その人の打刻を勤務の日ごとに分ける。確定や締めの済んだ月は前の分け方のまま（D-065） */
export function workDateGroupsOf(
  dependencies: Dependencies,
  employeeId: string,
  punches: readonly Punch[],
) {
  return groupByWorkDate(punches, finalizedUntilOf(dependencies, employeeId));
}
