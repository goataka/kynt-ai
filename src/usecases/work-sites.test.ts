import { loadTestData } from "../demo/test-data";
import type { Dependencies } from "./dependencies";
import {
  saveWorkSites,
  SettingsRuleError,
  splitWorkSites,
  workSitesMax,
} from "./settings";
import { createTestDependencies } from "./test-dependencies";

/** 試しのデータ。日本時間の2026-12-22 12:00 */
async function setup() {
  const now = "2026-12-22T03:00:00Z";
  const { dependencies, store } = createTestDependencies(now);
  await loadTestData(store, new Date(now));
  return dependencies;
}

const find = (dependencies: Dependencies, id: string) =>
  dependencies.repositories.employees.list().find((e) => e.id === id)!;

const sitesOf = (dependencies: Dependencies) =>
  dependencies.repositories.settings.get().workSites;

describe("勤務先の一覧 要件 A-13", () => {
  it("AC-A13 試しのデータには勤務先の一覧がある", async () => {
    const dependencies = await setup();
    expect(sitesOf(dependencies)).toEqual(["駅前店", "中央店", "北の現場"]);
  });

  it("AC-A13 人事・労務が決めると、前後の空白と空の行と重なりを除いて残り、監査ログに前と後が残る", async () => {
    const dependencies = await setup();
    expect(
      saveWorkSites(
        dependencies,
        find(dependencies, "E002"),
        [" 本店 ", "", "本店", "西の現場"],
        { reason: "店舗が増えた" },
      ),
    ).toBe(true);
    expect(sitesOf(dependencies)).toEqual(["本店", "西の現場"]);
    const log = dependencies.repositories.auditLogs.list().at(-1)!;
    expect(log.action).toBe("workSitesChanged");
    expect(log.before).toBe("駅前店、中央店、北の現場");
    expect(log.after).toBe("本店、西の現場");
    expect(
      saveWorkSites(dependencies, find(dependencies, "E002"), [
        "本店",
        "西の現場",
      ]),
    ).toBe(false);
  });

  it("AC-A13 空にすると一覧が無くなる", async () => {
    const dependencies = await setup();
    saveWorkSites(dependencies, find(dependencies, "E002"), ["  "]);
    expect(sitesOf(dependencies)).toBeUndefined();
  });

  it.each([
    ["人事・労務でない人", "E004", ["本店"], "人事・労務とシステム管理者"],
    ["長すぎる名前", "E002", ["あ".repeat(41)], "40文字まで"],
    [
      "多すぎる数",
      "E002",
      Array.from({ length: workSitesMax + 1 }, (_, i) => `店${i}`),
      `${workSitesMax}か所まで`,
    ],
  ])("AC-A13 %s は断る", async (_, actorId, sites, message) => {
    const dependencies = await setup();
    expect(() =>
      saveWorkSites(dependencies, find(dependencies, actorId), sites),
    ).toThrow(SettingsRuleError);
    expect(() =>
      saveWorkSites(dependencies, find(dependencies, actorId), sites),
    ).toThrow(message);
    expect(sitesOf(dependencies)).toEqual(["駅前店", "中央店", "北の現場"]);
  });
});

describe("勤務先の一覧の入力の分け方", () => {
  it("AC-K71 D-069 改行のほか、読点、カンマ、タブでも分け、空と重なりを除く", () => {
    expect(
      splitWorkSites("第1圃場、第2圃場,選果場\r\n倉庫\t\n、第1圃場，北の畑"),
    ).toEqual(["第1圃場", "第2圃場", "選果場", "倉庫", "北の畑"]);
    expect(splitWorkSites("  \n、")).toEqual([]);
  });
});
