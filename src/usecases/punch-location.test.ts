import { initialPunchLocationOf, recordPunch } from "./punch";
import { createTestDependencies } from "./test-dependencies";

const punch = (location: "office" | "remote" | "direct") =>
  ({ employeeId: "e1", kind: "clockIn", location }) as const;

describe("打刻の働く場所の初めの値 PURE P-2", () => {
  it("AC-K76 打刻の無い人は出社で始まる", () => {
    const { dependencies } = createTestDependencies("2026-12-14T00:00:00Z");

    expect(initialPunchLocationOf(dependencies, "e1")).toBe("office");
  });

  it("AC-K76 最後の打刻が在宅なら、次も在宅で始まる。最後が出社なら出社で始まる", () => {
    const { dependencies, setNow } = createTestDependencies(
      "2026-12-14T00:00:00Z",
    );
    recordPunch(dependencies, punch("remote"));
    expect(initialPunchLocationOf(dependencies, "e1")).toBe("remote");

    setNow("2026-12-14T09:00:00Z");
    recordPunch(dependencies, { ...punch("office"), kind: "clockOut" });
    expect(initialPunchLocationOf(dependencies, "e1")).toBe("office");
  });

  it("AC-K76 直行直帰はその日だけの場所なので、次は出社で始まる", () => {
    const { dependencies } = createTestDependencies("2026-12-14T00:00:00Z");
    recordPunch(dependencies, punch("direct"));

    expect(initialPunchLocationOf(dependencies, "e1")).toBe("office");
  });

  it("AC-K76 ほかの人の打刻の場所は使わない", () => {
    const { dependencies } = createTestDependencies("2026-12-14T00:00:00Z");
    recordPunch(dependencies, { ...punch("remote"), employeeId: "e2" });

    expect(initialPunchLocationOf(dependencies, "e1")).toBe("office");
  });
});
