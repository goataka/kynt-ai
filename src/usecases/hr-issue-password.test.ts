import type { Employee } from "../domain/employee";
import { loadTestData, testPassword } from "../demo/test-data";
import {
  canHrIssuePasswordFor,
  login,
  mustChangePassword,
  PasswordRuleError,
  resetPassword,
} from "./auth";
import { createTestDependencies } from "./test-dependencies";

// E002 は人事・労務、E001 はシステム管理者、E003 は上長（デモのデータ）
async function setup() {
  const { dependencies, store } = createTestDependencies(
    "2026-12-14T00:00:00Z",
  );
  await loadTestData(store, dependencies.now());
  return dependencies;
}

const newcomer = (id: string, given: Partial<Employee> = {}): Employee => ({
  id,
  name: "試し 新人",
  department: "営業部",
  managerId: "E003",
  delegateId: undefined,
  roles: ["employee"],
  hireDate: "2026-12-14",
  workStyleId: "W01",
  ...given,
});

describe("人事・労務の仮のパスワードの発行 PURE P-10", () => {
  it("AC-K75 人事・労務は、まだパスワードの無い従業員に仮のパスワードを発行でき、発行した人が監査ログに残る", async () => {
    const dependencies = await setup();
    dependencies.repositories.employees.save(newcomer("N001"));

    await resetPassword(dependencies, "E002", "N001", "first-2026");

    expect(mustChangePassword(dependencies, "N001")).toBe(true);
    expect(
      dependencies.repositories.auditLogs
        .list()
        .find(
          (log) => log.action === "passwordReset" && log.targetId === "N001",
        )?.actorId,
    ).toBe("E002");
    await expect(
      login(dependencies, "N001", "first-2026"),
    ).resolves.toBeDefined();
  });

  it("AC-K75 なりすましを防ぐ：人事・労務は、上長やほかの人のパスワードを発行し直せず、上長は今のパスワードのまま入れる", async () => {
    const dependencies = await setup();

    await expect(
      resetPassword(dependencies, "E002", "E003", "takeover-2026"),
    ).rejects.toThrow(PasswordRuleError);
    await expect(
      login(dependencies, "E003", "takeover-2026"),
    ).rejects.toThrow();
    await expect(
      login(dependencies, "E003", testPassword),
    ).resolves.toBeDefined();
  });

  it("AC-K75 一度発行した人は、人事・労務からは発行し直せない（再設定はシステム管理者だけ）", async () => {
    const dependencies = await setup();
    dependencies.repositories.employees.save(newcomer("N001"));
    await resetPassword(dependencies, "E002", "N001", "first-2026");

    await expect(
      resetPassword(dependencies, "E002", "N001", "again-2026"),
    ).rejects.toThrow("システム管理者に頼んでください");
    await expect(
      resetPassword(dependencies, "E001", "N001", "again-2026"),
    ).resolves.toBeUndefined();
  });

  it.each<[string, (deps: Awaited<ReturnType<typeof setup>>) => void]>([
    [
      "上長の役割を持つ人",
      (deps) =>
        deps.repositories.employees.save(
          newcomer("N001", { roles: ["employee", "manager"] }),
        ),
    ],
    [
      "人事・労務の役割を持つ人",
      (deps) =>
        deps.repositories.employees.save(
          newcomer("N001", { roles: ["employee", "hr"] }),
        ),
    ],
    [
      "システム管理者の役割を持つ人",
      (deps) =>
        deps.repositories.employees.save(
          newcomer("N001", { roles: ["employee", "admin"] }),
        ),
    ],
    [
      "部下のいる人（上長に入っている）",
      (deps) => {
        deps.repositories.employees.save(newcomer("N001"));
        deps.repositories.employees.save(
          newcomer("N002", { managerId: "N001" }),
        );
      },
    ],
    [
      "前もって入れた異動で上長になる人",
      (deps) => {
        deps.repositories.employees.save(newcomer("N001"));
        deps.repositories.employees.save(
          newcomer("N002", {
            transfer: {
              effectiveDate: "2027-01-01",
              department: "営業部",
              managerId: "N001",
            },
          }),
        );
      },
    ],
    [
      "代理承認者",
      (deps) => {
        deps.repositories.employees.save(newcomer("N001"));
        deps.repositories.employees.save(
          newcomer("N002", { delegateId: "N001" }),
        );
      },
    ],
  ])(
    "AC-K75 なりすましを防ぐ：%sには、人事・労務は発行できない",
    async (_, arrange) => {
      const dependencies = await setup();
      arrange(dependencies);

      expect(canHrIssuePasswordFor(dependencies, "E002", "N001")).toBe(false);
      await expect(
        resetPassword(dependencies, "E002", "N001", "first-2026"),
      ).rejects.toThrow(PasswordRuleError);
      expect(dependencies.repositories.credentials.find("N001")).toBe(
        undefined,
      );
    },
  );

  it("AC-K75 人事・労務でもシステム管理者でもない人は発行できない", async () => {
    const dependencies = await setup();
    dependencies.repositories.employees.save(newcomer("N001"));

    await expect(
      resetPassword(dependencies, "E003", "N001", "first-2026"),
    ).rejects.toThrow("システム管理者だけ");
  });
});
