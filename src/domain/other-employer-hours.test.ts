import {
  describeOtherEmployerHours,
  otherEmployerHoursProblemOf,
  otherEmployerMinutesIn,
} from "./other-employer-hours";

describe("ほかの会社の時間の申告（C-11）", () => {
  it.each([
    [[{ month: "2026-13", minutes: 60 }], "年-月"],
    [
      [
        { month: "2026-12", minutes: 60 },
        { month: "2026-12", minutes: 30 },
      ],
      "1つの月に1件",
    ],
    [[{ month: "2026-12", minutes: -1 }], "0以上"],
  ])("AC-C37: 正しくない申告を断る %#", (list, message) => {
    expect(otherEmployerHoursProblemOf(list)).toContain(message);
  });

  it("AC-C37: 正しい申告は通し、月の時間を返す", () => {
    const list = [{ month: "2026-12", minutes: 90 }];
    expect(otherEmployerHoursProblemOf(list)).toBeUndefined();
    expect(otherEmployerHoursProblemOf(undefined)).toBeUndefined();
    expect(otherEmployerMinutesIn(list, "2026-12")).toBe(90);
    expect(otherEmployerMinutesIn(list, "2026-11")).toBe(0);
    expect(describeOtherEmployerHours(list)).toBe("2026-12は1.5時間");
    expect(describeOtherEmployerHours(undefined)).toBe("なし");
  });
});
