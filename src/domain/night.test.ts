import { longestNightStreakOf } from "./night";

const day = (date: string, nightMinutes: number) => ({ date, nightMinutes });

describe("longestNightStreakOf", () => {
  it("AC-F24 暦の上で続く、深夜を含む勤務のいちばん長い並びを返す", () => {
    expect(
      longestNightStreakOf([
        day("2026-12-01", 60),
        day("2026-12-02", 0),
        day("2026-12-03", 60),
        day("2026-12-04", 1),
        day("2026-12-05", 420),
      ]),
    ).toEqual({ days: 3, lastDate: "2026-12-05" });
  });

  it("AC-F24 月をまたいでも続けて数え、深夜の無い日で切る", () => {
    expect(
      longestNightStreakOf([
        day("2026-11-30", 60),
        day("2026-12-01", 60),
        day("2026-12-02", 0),
      ]),
    ).toEqual({ days: 2, lastDate: "2026-12-01" });
    expect(longestNightStreakOf([day("2026-12-01", 0)])).toBeUndefined();
  });

  it("AC-F24 前の月にもっと長い並びがあっても、今月に最後の日がある並びを返す", () => {
    const days = [
      ...["26", "27", "28", "29", "30"].map((d) => day(`2026-11-${d}`, 60)),
      day("2026-12-01", 0),
      day("2026-12-02", 60),
      day("2026-12-03", 60),
      day("2026-12-04", 60),
    ];
    expect(longestNightStreakOf(days, "2026-12-01")).toEqual({
      days: 3,
      lastDate: "2026-12-04",
    });
    expect(
      longestNightStreakOf(days.slice(0, 6), "2026-12-01"),
    ).toBeUndefined();
  });
});
