import { requestTimingOf } from "./request";

describe("申請の事前と事後（D-12）", () => {
  const overtime = { kind: "overtime", targetDate: "2026-12-14" } as const;

  it("AC-D25: 申請の時に決めた値を使い、無い時は申請の日と対象の日で決める。同じ日は分からない", () => {
    expect(
      requestTimingOf({ ...overtime, timing: "after" }, "2026-12-13"),
    ).toBe("after");
    expect(requestTimingOf(overtime, "2026-12-13")).toBe("before");
    expect(requestTimingOf(overtime, "2026-12-15")).toBe("after");
    expect(requestTimingOf(overtime, "2026-12-14")).toBeUndefined();
    expect(
      requestTimingOf(
        { kind: "leave", targetDate: "2026-12-14" },
        "2026-12-13",
      ),
    ).toBeUndefined();
  });
});
