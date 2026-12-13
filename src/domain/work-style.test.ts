import {
  defaultWorkStyles,
  minimumBreakMinutesFor,
  workStyleProblemsOf,
  type WorkStyle,
} from "./work-style";

const fixed: WorkStyle = {
  id: "W10",
  name: "早番",
  kind: "fixed",
  scheduledMinutes: 450,
  deemedMinutes: 0,
  startTime: "08:00",
  endTime: "16:30",
  breakMinutes: 60,
};

describe("勤務形態の確かめ", () => {
  it("B-01 よく使う勤務形態は、どれも確かめを通る", () => {
    defaultWorkStyles.forEach((style) =>
      expect(workStyleProblemsOf(style)).toEqual([]),
    );
  });

  it("B-01 始業から終業までから休憩を引くと、所定労働時間と合う", () => {
    expect(workStyleProblemsOf(fixed)).toEqual([]);
    expect(
      workStyleProblemsOf({ ...fixed, scheduledMinutes: 420 }).join(),
    ).toContain("合いません");
  });

  it("L-01 1日の所定労働時間は8時間まで", () => {
    expect(
      workStyleProblemsOf({
        ...fixed,
        scheduledMinutes: 540,
        startTime: undefined,
        endTime: undefined,
      }).join(),
    ).toContain("第32条");
  });

  it.each([
    [360, 0],
    [361, 45],
    [480, 45],
    [481, 60],
  ])("L-02 %i分働く日の休憩の下限は%i分", (work, minimum) => {
    expect(minimumBreakMinutesFor(work)).toBe(minimum);
  });

  it("L-02 6時間を超える日に休憩が45分より短いと登録しない", () => {
    expect(
      workStyleProblemsOf({
        ...fixed,
        scheduledMinutes: 450,
        endTime: "15:50",
        breakMinutes: 20,
      }).join(),
    ).toContain("第34条");
  });

  it("B-04 裁量労働はみなし時間が要る", () => {
    expect(
      workStyleProblemsOf({
        ...fixed,
        kind: "discretionary",
        deemedMinutes: 0,
      }).join(),
    ).toContain("みなし");
  });

  it("始業と終業は両方を入れる", () => {
    expect(
      workStyleProblemsOf({ ...fixed, endTime: undefined }).join(),
    ).toContain("両方");
  });
});
