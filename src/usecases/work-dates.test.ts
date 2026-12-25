import { loadTestData } from "../demo/test-data";
import type { Punch } from "../domain/punch";
import { createTestDependencies } from "./test-dependencies";
import { finalizedUntilOf, workDateGroupsOf } from "./work-dates";

/** 試しのデータでは、E004 の 2026-11 分が締めてあり、E005 の 2026-11 分は本人が確定している。締め日は月末 */
async function setup() {
  const now = "2026-12-20T00:00:00Z";
  const { dependencies, store } = createTestDependencies(now);
  await loadTestData(store, new Date(now));
  return dependencies;
}

const punch = (kind: Punch["kind"], at: string): Punch => ({
  id: `${kind}-${at}`,
  employeeId: "E004",
  kind,
  location: "office",
  punchedAt: new Date(at).toISOString(),
});

// 退勤まで打った日の次の日に、出勤を打たず退勤だけを打った
const forgotClockIn = (first: string, next: string) => [
  punch("clockIn", `${first}T09:00:00+09:00`),
  punch("clockOut", `${first}T18:00:00+09:00`),
  punch("clockOut", `${next}T18:00:00+09:00`),
];

describe("L-20 D-065 確定や締めの済んだ月の勤務の日の分け方は変えない", () => {
  it("D-065 確定、承認、締めの済んだいちばん後の月の、期間の最後の日を返す", async () => {
    const dependencies = await setup();
    expect(finalizedUntilOf(dependencies, "E004")).toBe("2026-11-30");
    expect(finalizedUntilOf(dependencies, "E005")).toBe("2026-11-30");
    expect(finalizedUntilOf(dependencies, "E009")).toBeUndefined();
  });

  it("D-065 締めた月の中は前の分け方のままにし、締めていない月は新しい分け方にする", async () => {
    const dependencies = await setup();
    const closed = workDateGroupsOf(
      dependencies,
      "E004",
      forgotClockIn("2026-11-13", "2026-11-14"),
    );
    expect(closed.get("2026-11-13")).toHaveLength(3);
    expect(closed.has("2026-11-14")).toBe(false);

    const open = workDateGroupsOf(
      dependencies,
      "E004",
      forgotClockIn("2026-12-10", "2026-12-11"),
    );
    expect(open.get("2026-12-10")).toHaveLength(2);
    expect(open.get("2026-12-11")).toHaveLength(1);
  });

  it("D-065 締めた月の最後の日の勤務に続く打刻も、前の分け方のまま締めた月に入れる", async () => {
    const dependencies = await setup();
    const groups = workDateGroupsOf(
      dependencies,
      "E004",
      forgotClockIn("2026-11-30", "2026-12-01"),
    );
    expect(groups.get("2026-11-30")).toHaveLength(3);
  });
});
