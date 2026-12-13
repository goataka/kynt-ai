import { closingDayProblemOf, closingPeriodOf, daysOf } from "./closing";

describe("closingPeriodOf 要件 G-04", () => {
  it("月末締めは、その月の1日から末日", () => {
    expect(closingPeriodOf("2026-12", undefined)).toEqual({
      first: "2026-12-01",
      last: "2026-12-31",
    });
  });

  it("AC-G05 20日締めは、11月21日から12月20日を12月分とする", () => {
    expect(closingPeriodOf("2026-12", 20)).toEqual({
      first: "2026-11-21",
      last: "2026-12-20",
    });
  });

  it("年をまたぐ月と、2月を含む期間", () => {
    expect(closingPeriodOf("2027-01", 20)).toEqual({
      first: "2026-12-21",
      last: "2027-01-20",
    });
    const march = closingPeriodOf("2027-03", 28);
    expect(march).toEqual({ first: "2027-03-01", last: "2027-03-28" });
    expect(daysOf(march)).toBe(28);
  });

  it("締め日は1日から28日まで", () => {
    expect(closingDayProblemOf(undefined)).toBeUndefined();
    expect(closingDayProblemOf(1)).toBeUndefined();
    expect(closingDayProblemOf(28)).toBeUndefined();
    expect(closingDayProblemOf(29)).toBeDefined();
    expect(closingDayProblemOf(0)).toBeDefined();
    expect(closingDayProblemOf(1.5)).toBeDefined();
  });
});
