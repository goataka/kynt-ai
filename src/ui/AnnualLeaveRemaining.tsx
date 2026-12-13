import type { leaveSummaryOf } from "../usecases/leave";

type Props = Readonly<{
  summary: Pick<
    ReturnType<typeof leaveSummaryOf>,
    "balance" | "planned" | "pendingDays"
  >;
}>;

/**
 * 年次有給休暇の残り。今日の時点の残りと、承認済みの予定を引いた残りを並べて出す。AC-E28、要件 E-02
 * 承認待ちの申請は、どちらの残りにも入れず、別に出す
 */
export function AnnualLeaveRemaining({ summary }: Props) {
  const { balance, planned, pendingDays } = summary;
  const subtracted = balance.remaining - planned.remaining;
  return (
    <div>
      <p>年次有給休暇の今日の時点の残り：{balance.remaining}日</p>
      <p>
        年次有給休暇の承認済みの予定を引いた残り：{planned.remaining}日
        {subtracted > 0 &&
          `（今日より後の承認済みの休暇${subtracted}日を引いた数）`}
      </p>
      {planned.fromFutureGrants > 0 && (
        <p>
          今日より後の承認済みの休暇のうち{planned.fromFutureGrants}
          日は、今日より後に付与される分から引くため、上の残りからは引いていません。
        </p>
      )}
      {pendingDays > 0 && (
        <p>
          承認待ちの年次有給休暇{pendingDays}
          日は、どちらの残りにも入れていません。
        </p>
      )}
    </div>
  );
}
