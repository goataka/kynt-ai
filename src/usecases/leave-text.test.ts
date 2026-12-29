import { loadTestData } from "../demo/test-data";
import { crossesNoon } from "../domain/shift";
import type { EmployeeId } from "../domain/employee";
import { leaveTextOn } from "./leave-text";
import { createTestDependencies } from "./test-dependencies";

async function setup() {
  const now = "2026-12-14T00:00:00Z";
  const { dependencies, store } = createTestDependencies(now);
  await loadTestData(store, new Date(now));
  return dependencies;
}

describe("半休の名前（新-81）", () => {
  it.each([
    ["09:00", "18:00", true],
    ["07:00", "16:00", true],
    ["13:00", "22:00", false],
    ["22:00", "07:00", false],
    ["09:00", "12:00", false],
    ["12:00", "17:00", false],
    // 次の日の昼をまたぐ夜からの勤務
    ["20:00", "13:00", true],
  ])("AC-E44 %s から %s の勤務が昼をまたぐか", (start, end, crosses) => {
    expect(crossesNoon(start, end)).toBe(crosses);
  });

  it.each([
    // E009 はシフト。12月20日は夜勤、23日は遅番、21日は早番、18日は割り当て無し
    ["E009", "2026-12-20", "勤務の前半の半休", "勤務の後半の半休"],
    ["E009", "2026-12-23", "勤務の前半の半休", "勤務の後半の半休"],
    ["E009", "2026-12-21", "午前半休", "午後半休"],
    ["E009", "2026-12-18", "午前半休", "午後半休"],
    // 固定時間（9時から18時）、フレックス、日を選ぶ前、居ない人
    ["E004", "2026-12-21", "午前半休", "午後半休"],
    ["E005", "2026-12-21", "午前半休", "午後半休"],
    ["E009", "", "午前半休", "午後半休"],
    ["E999", "2026-12-20", "午前半休", "午後半休"],
  ])(
    "AC-E44 %s の %s の半休は「%s」と「%s」",
    async (id, date, first, second) => {
      const dependencies = await setup();
      const textOf = (unit: "morning" | "afternoon") =>
        leaveTextOn(dependencies, id as EmployeeId, date, { unit });
      expect([textOf("morning"), textOf("afternoon")]).toEqual([first, second]);
    },
  );

  it("AC-E44 全日と時間単位の名前は、夜勤の日も変わらない", async () => {
    const dependencies = await setup();
    const textOf = (leave: Parameters<typeof leaveTextOn>[3]) =>
      leaveTextOn(dependencies, "E009" as EmployeeId, "2026-12-20", leave);
    expect(textOf({ unit: "full" })).toBe("全日");
    expect(textOf({ unit: "hours", hours: 2 })).toBe("2時間");
  });
});
