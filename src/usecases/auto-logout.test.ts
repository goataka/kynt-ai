import { loadTestData } from "../demo/test-data";
import { autoLogoutMessage, logout } from "./auth";
import type { Dependencies } from "./dependencies";
import { saveAutoLogoutMinutes, SettingsRuleError } from "./settings";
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

describe("共用の端末の自動のログアウト 要件 K-31", () => {
  it("AC-K66 I-07 システム管理者が分を決め、変えた時だけ会社のルールの変更として監査ログに残る。空にすると使わない", async () => {
    const dependencies = await setup();
    const { settings, auditLogs } = dependencies.repositories;
    expect(settings.get().autoLogoutMinutes).toBeUndefined();
    for (const id of ["E002", "E004"]) {
      expect(() =>
        saveAutoLogoutMinutes(dependencies, find(dependencies, id), 5),
      ).toThrow(SettingsRuleError);
    }

    expect(
      saveAutoLogoutMinutes(dependencies, find(dependencies, "E001"), 5, {
        reason: "工場の共用のパソコン",
      }),
    ).toBe(true);
    expect(settings.get().autoLogoutMinutes).toBe(5);
    const log = auditLogs.list().at(-1)!;
    expect([log.action, log.before, log.after]).toEqual([
      "autoLogoutChanged",
      "使わない",
      "5分",
    ]);
    expect(log.reason).toContain("工場の共用のパソコン");

    const count = auditLogs.list().length;
    expect(
      saveAutoLogoutMinutes(dependencies, find(dependencies, "E001"), 5),
    ).toBe(false);
    expect(auditLogs.list()).toHaveLength(count);

    saveAutoLogoutMinutes(dependencies, find(dependencies, "E001"), undefined);
    expect(settings.get().autoLogoutMinutes).toBeUndefined();
    expect(auditLogs.list().at(-1)!.after).toBe("使わない");
  });

  it.each([0, -1, 2.5, 481, Number.NaN])(
    "AC-K66 %s分は決められない",
    async (minutes) => {
      const dependencies = await setup();
      expect(() =>
        saveAutoLogoutMinutes(
          dependencies,
          find(dependencies, "E001"),
          minutes,
        ),
      ).toThrow("1分から480分まで");
      expect(
        dependencies.repositories.settings.get().autoLogoutMinutes,
      ).toBeUndefined();
    },
  );

  it("AC-K66 自動でログアウトした時は、何分たったかを監査ログに残し、次の人に理由を出す", async () => {
    const dependencies = await setup();
    logout(dependencies, "E004", 5);
    const log = dependencies.repositories.auditLogs.list().at(-1)!;
    expect([log.action, log.actorId, log.detail]).toEqual([
      "logout",
      "E004",
      "操作が無いまま5分たったので、自動でログアウトした",
    ]);
    expect(autoLogoutMessage(5)).toContain("自動でログアウトしました");
  });
});
