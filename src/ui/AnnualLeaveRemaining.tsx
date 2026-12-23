import { annualLeaveAmountText } from "../domain/leave";
import type { leaveSummaryOf } from "../usecases/leave";

type Props = Readonly<{
  summary: Pick<
    ReturnType<typeof leaveSummaryOf>,
    "balance" | "planned" | "pendingDays"
  >;
  /** 1日分の時間数。時間単位の年休で端が出た時に「9日と6時間」と読む。AC-E41 */
  dayHours?: number | undefined;
}>;

/**
 * 年次有給休暇の残り。今日の時点の残りと、承認済みの予定を引いた残りを並べて出す。AC-E28、要件 E-02
 * 承認待ちの申請は、どちらの残りにも入れず、別に出す
 */
export function AnnualLeaveRemaining({ summary, dayHours }: Props) {
  const { balance, planned, pendingDays } = summary;
  const text = (days: number) => annualLeaveAmountText(days, dayHours);
  const subtracted = balance.remaining - planned.remaining;
  return (
    <div>
      <p>年次有給休暇の今日の時点の残り：{text(balance.remaining)}</p>
      <p>
        年次有給休暇の承認済みの予定を引いた残り：{text(planned.remaining)}
        {subtracted > 0 &&
          `（今日より後の承認済みの休暇${text(subtracted)}を引いた数）`}
      </p>
      {planned.fromFutureGrants > 0 && (
        <p>
          今日より後の承認済みの休暇のうち{text(planned.fromFutureGrants)}
          は、今日より後に付与される分から引くため、上の残りからは引いていません。
        </p>
      )}
      {pendingDays > 0 && (
        <p>
          承認待ちの年次有給休暇{text(pendingDays)}
          は、どちらの残りにも入れていません。
        </p>
      )}
    </div>
  );
}
