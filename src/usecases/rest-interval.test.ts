import { loadTestData } from "../demo/test-data";
import type { Dependencies } from "./dependencies";
import { saveRestInterval, SettingsRuleError } from "./settings";
import { createTestDependencies } from "./test-dependencies";
import { attentionByDateOf } from "./timesheet";

/** 試しのデータ。日本時間の2026-12-22 12:00 */
async function setup() {
  const now = "2026-12-22T03:00:00Z";
  const { dependencies, store } = createTestDependencies(now);
  await loadTestData(store, new Date(now));
  return dependencies;
}

const find = (dependencies: Dependencies, id: string) =>
  dependencies.repositories.employees.list().find((e) => e.id === id)!;

/** E011 が土曜の13時から23時、日曜の8時から12時に働いた。休息は9時間 */
function addShortRest(dependencies: Dependencies) {
  const punch = (id: string, kind: "clockIn" | "clockOut", local: string) =>
    dependencies.repositories.punches.append({
      id,
      employeeId: "E011",
      kind,
      location: "office",
      punchedAt: new Date(`${local}:00+09:00`).toISOString(),
    });
  punch("rest-in-1", "clockIn", "2026-12-19T13:00");
  punch("rest-out-1", "clockOut", "2026-12-19T23:00");
  punch("rest-in-2", "clockIn", "2026-12-20T08:00");
  punch("rest-out-2", "clockOut", "2026-12-20T12:00");
}

const flagsOn = (dependencies: Dependencies, date: string) =>
  attentionByDateOf(dependencies, find(dependencies, "E011"), "2026-12").get(
    date,
  ) ?? [];

describe("L-50 C-07 勤務間インターバル", () => {
  it("L-50 AC-C20 休息の時間が初めの11時間の会社で、休息が9時間の日に、勤務表の要確認に休息不足が出る", async () => {
    const dependencies = await setup();
    addShortRest(dependencies);

    expect(flagsOn(dependencies, "2026-12-20")).toContain("休息不足");
    expect(flagsOn(dependencies, "2026-12-19")).not.toContain("休息不足");
  });

  it("L-50 AC-C20 月をまたいでも、前の月の末日の遅い退勤から測る", async () => {
    const dependencies = await setup();
    const punch = (id: string, kind: "clockIn" | "clockOut", local: string) =>
      dependencies.repositories.punches.append({
        id,
        employeeId: "E011",
        kind,
        location: "office",
        punchedAt: new Date(`${local}:00+09:00`).toISOString(),
      });
    punch("edge-in-1", "clockIn", "2026-11-30T14:00");
    punch("edge-out-1", "clockOut", "2026-11-30T23:30");

    // 12月1日の出勤は試しのデータでは9時。休息は9時間30分で、11時間に足りない
    expect(flagsOn(dependencies, "2026-12-01")).toContain("休息不足");
  });

  it("L-50 AC-C21 休息の時間を9時間にすると休息不足は出ず、0にすると使わない", async () => {
    const dependencies = await setup();
    addShortRest(dependencies);
    const e002 = find(dependencies, "E002");

    saveRestInterval(dependencies, e002, 9 * 60);
    expect(flagsOn(dependencies, "2026-12-20")).not.toContain("休息不足");
    saveRestInterval(dependencies, e002, 10 * 60);
    expect(flagsOn(dependencies, "2026-12-20")).toContain("休息不足");
    saveRestInterval(dependencies, e002, 0);
    expect(flagsOn(dependencies, "2026-12-20")).not.toContain("休息不足");
  });

  it("L-50 AC-C22 I-07 人事・労務が休息の時間を変えると、変更の前と後と理由が会社のルールの変更として監査ログに残る。ほかの人は変えられない", async () => {
    const dependencies = await setup();
    expect(() =>
      saveRestInterval(dependencies, find(dependencies, "E004"), 9 * 60),
    ).toThrow(SettingsRuleError);
    expect(() =>
      saveRestInterval(dependencies, find(dependencies, "E002"), 25 * 60),
    ).toThrow("0時間から24時間");

    saveRestInterval(dependencies, find(dependencies, "E002"), 9 * 60, {
      reason: "労使で9時間と決めた",
    });

    const log = dependencies.repositories.auditLogs.list().at(-1)!;
    expect([log.action, log.before, log.after]).toEqual([
      "restIntervalChanged",
      "11時間",
      "9時間",
    ]);
    expect(log.reason).toContain("労使で9時間と決めた");
    const count = dependencies.repositories.auditLogs.list().length;
    expect(
      saveRestInterval(dependencies, find(dependencies, "E002"), 9 * 60),
    ).toBe(false);
    expect(dependencies.repositories.auditLogs.list()).toHaveLength(count);
  });
});
