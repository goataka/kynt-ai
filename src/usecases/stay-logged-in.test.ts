import type { Employee } from "../domain/employee";
import { loadTestData, testPassword } from "../demo/test-data";
import {
  changePassword,
  login,
  rememberedLoginDays,
  rememberedLoginProblemOf,
} from "./auth";
import { saveAutoLogoutMinutes } from "./settings";
import { createTestDependencies } from "./test-dependencies";

// E004 は従業員だけ、E003 は上長、E002 は人事・労務、E001 はシステム管理者（試しのデータ）
async function setup() {
  const test = createTestDependencies("2026-12-14T00:00:00Z");
  await loadTestData(test.store, test.dependencies.now());
  return test;
}

describe("この端末でログインしたままにする PURE P-1", () => {
  it("AC-K78 従業員の役割だけの人が選ぶと、30日の期限と最後の操作の時を返し、監査ログに残す", async () => {
    const { dependencies } = await setup();

    const result = await login(dependencies, "E004", testPassword, true);

    const now = dependencies.now().getTime();
    expect(result.remembered).toEqual({
      credentialChangedAt:
        dependencies.repositories.credentials.find("E004")?.changedAt,
      expiresAt: now + rememberedLoginDays * 86_400_000,
      lastActiveAt: now,
    });
    expect(
      dependencies.repositories.auditLogs
        .list()
        .filter((log) => log.action === "login")
        .at(-1)?.detail,
    ).toBe("この端末でログインしたままにする");
  });

  it("AC-K78 選ばない時と、上長、人事・労務、システム管理者は、ログインを端末に残さない", async () => {
    const { dependencies } = await setup();

    expect(
      (await login(dependencies, "E004", testPassword)).remembered,
    ).toBeUndefined();
    for (const id of ["E003", "E002", "E001"]) {
      expect(
        (await login(dependencies, id, testPassword, true)).remembered,
      ).toBeUndefined();
    }
  });

  it("AC-K78 残したログインは、期限の後、パスワードを変えた後、上長になった後は使えない", async () => {
    const { dependencies, setNow } = await setup();
    const { remembered } = await login(
      dependencies,
      "E004",
      testPassword,
      true,
    );
    if (!remembered) throw new Error("ログインが残っていない");

    expect(
      rememberedLoginProblemOf(dependencies, "E004", remembered),
    ).toBeUndefined();
    setNow("2027-01-14T00:00:01Z");
    expect(rememberedLoginProblemOf(dependencies, "E004", remembered)).toBe(
      "ended",
    );

    setNow("2026-12-15T00:00:00Z");
    await changePassword(dependencies, "E004", testPassword, "new-pass-2026");
    expect(rememberedLoginProblemOf(dependencies, "E004", remembered)).toBe(
      "ended",
    );
  });

  it("AC-K78 後から部下が付いて上長になった人は、残したログインが切れる", async () => {
    const { dependencies } = await setup();
    const { remembered } = await login(
      dependencies,
      "E004",
      testPassword,
      true,
    );
    if (!remembered) throw new Error("ログインが残っていない");
    const subordinate: Employee = {
      ...dependencies.repositories.employees
        .list()
        .find(({ id }) => id === "E005")!,
      managerId: "E004",
    };
    dependencies.repositories.employees.save(subordinate);

    expect(rememberedLoginProblemOf(dependencies, "E004", remembered)).toBe(
      "ended",
    );
  });

  it("AC-K78 会社が自動ログアウトを決めた時は、その時間より長く操作が無いと使えない", async () => {
    const { dependencies, setNow } = await setup();
    const admin = dependencies.repositories.employees
      .list()
      .find(({ id }) => id === "E001")!;
    saveAutoLogoutMinutes(dependencies, admin, 30);
    const { remembered } = await login(
      dependencies,
      "E004",
      testPassword,
      true,
    );
    if (!remembered) throw new Error("ログインが残っていない");

    setNow("2026-12-14T00:29:00Z");
    expect(
      rememberedLoginProblemOf(dependencies, "E004", remembered),
    ).toBeUndefined();
    setNow("2026-12-14T00:31:00Z");
    expect(rememberedLoginProblemOf(dependencies, "E004", remembered)).toBe(
      "idle",
    );
  });
});
