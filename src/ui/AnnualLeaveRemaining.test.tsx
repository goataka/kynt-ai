import { render, screen } from "@testing-library/react";
import { AnnualLeaveRemaining } from "./AnnualLeaveRemaining";

const summaryOf = (
  planned: Partial<{ remaining: number; fromFutureGrants: number }>,
  pendingDays = 0,
) => ({
  balance: { grants: [], remaining: 9, shortage: 0 },
  planned: {
    grants: [],
    remaining: 9,
    plannedDays: 0,
    fromFutureGrants: 0,
    shortage: 0,
    ...planned,
  },
  pendingDays,
});

describe("AC-E28 L-15 年次有給休暇の2つの残り", () => {
  it("今日の時点の残りと、承認済みの予定を引いた残りを、引いた日数とともに並べて出す", () => {
    render(<AnnualLeaveRemaining summary={summaryOf({ remaining: 8.5 })} />);
    expect(
      screen.getByText("年次有給休暇の今日の時点の残り：9日"),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "年次有給休暇の承認済みの予定を引いた残り：8.5日（今日より後の承認済みの休暇0.5日を引いた数）",
      ),
    ).toBeTruthy();
  });

  it("先の付与から引く予定と、承認待ちの日数は、残りに入れずに別に出す", () => {
    render(
      <AnnualLeaveRemaining
        summary={summaryOf({ remaining: 0, fromFutureGrants: 1 }, 1.5)}
      />,
    );
    expect(
      screen.getByText(
        "今日より後の承認済みの休暇のうち1日は、今日より後に付与される分から引くため、上の残りからは引いていません。",
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "承認待ちの年次有給休暇1.5日は、どちらの残りにも入れていません。",
      ),
    ).toBeTruthy();
  });

  it("先の予定も承認待ちも無い時は、注記を出さない", () => {
    render(<AnnualLeaveRemaining summary={summaryOf({})} />);
    expect(
      screen.getByText("年次有給休暇の承認済みの予定を引いた残り：9日"),
    ).toBeTruthy();
    expect(screen.queryByText(/承認待ち/)).toBeNull();
    expect(screen.queryByText(/付与される分/)).toBeNull();
  });
});
