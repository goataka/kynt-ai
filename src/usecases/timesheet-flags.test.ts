import { loadTestData } from "../demo/test-data";
import { flagsOf } from "../domain/attendance-flags";
import type { Dependencies } from "./dependencies";
import { decideRequest } from "./requests";
import { createTestDependencies } from "./test-dependencies";
import { monthlyTimesheetOf } from "./timesheet";

/** 試しのデータの12月25日（日本時間） */
async function setup(now = "2026-12-25T03:00:00Z") {
  const { dependencies, store } = createTestDependencies(now);
  await loadTestData(store, new Date(now));
  return dependencies;
}
const find = (dependencies: Dependencies, id: string) =>
  dependencies.repositories.employees.list().find((e) => e.id === id)!;

function flagsOn(dependencies: Dependencies, id: string, date: string) {
  const { style, result, requests } = monthlyTimesheetOf(
    dependencies,
    find(dependencies, id),
    date.slice(0, 7),
  );
  const day = result.days.find((d) => d.date === date)!;
  return { day, flags: flagsOf(day, style, requests, "2026-12-25") };
}

describe("試しのデータの勤務表の印", () => {
  it("L-32 AC-C15 E004 の12/16は、残業の申請1時間に実績2時間で、乖離の印が付く", async () => {
    const dependencies = await setup();
    expect(flagsOn(dependencies, "E004", "2026-12-16").flags).toEqual([
      "申請より60分長い",
    ]);
  });

  it("L-33 AC-K08 E009 の12/22は、16時間30分を上限で切らずに記録し、長時間の印が付く", async () => {
    const dependencies = await setup();
    const { day, flags } = flagsOn(dependencies, "E009", "2026-12-22");
    expect(day.actualMinutes).toBe(16 * 60 + 30);
    expect(flags).toContain("長時間");
  });

  it("L-31 AC-D05 打刻修正が承認されると直した時刻で計算し、元の打刻も履歴に残る", async () => {
    const dependencies = await setup();
    const e004 = find(dependencies, "E004");
    const before = monthlyTimesheetOf(dependencies, e004, "2026-12");
    const dayBefore = before.result.days.find((d) => d.date === "2026-12-17")!;

    decideRequest(dependencies, {
      requestId: "T-R002",
      deciderId: "E003",
      decision: "approved",
      comment: "",
    });

    const after = monthlyTimesheetOf(dependencies, e004, "2026-12");
    const dayAfter = after.result.days.find((d) => d.date === "2026-12-17")!;
    expect(dayAfter.actualMinutes - dayBefore.actualMinutes).toBe(30);
    expect(
      after.history
        .filter((h) => h.punchedAt.startsWith("2026-12-17T09"))
        .map(({ id, requestStatus, used }) => ({ id, requestStatus, used })),
    ).toEqual([
      {
        id: "T-E004-2026-12-17-clockOut",
        requestStatus: undefined,
        used: false,
      },
      { id: "T-R002", requestStatus: "approved", used: true },
    ]);
  });
});
