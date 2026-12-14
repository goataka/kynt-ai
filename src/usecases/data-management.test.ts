import { exportBackup } from "../data/backup";
import { loadTestData, testPassword } from "../demo/test-data";
import { verifyAuditChain } from "../domain/audit-chain";
import { createFirstAdmin, login } from "./auth";
import {
  DataManagementError,
  importData,
  resetToTestData,
} from "./data-management";
import { createTestDependencies } from "./test-dependencies";

async function setupWithTestData() {
  const context = createTestDependencies("2026-12-14T00:00:00Z");
  await loadTestData(context.store, context.dependencies.now());
  return context;
}

const auditOf = (
  dependencies: Awaited<ReturnType<typeof setupWithTestData>>["dependencies"],
) => dependencies.repositories.auditLogs.list();

describe("データの読み込み", () => {
  it("AC-I03 AC-I06 L-21 I-01 読み込んでも前の監査ログを残し、読み込んだことを監査ログに残す", async () => {
    const source = await setupWithTestData();
    source.dependencies.repositories.auditLogs.append({
      id: "from-json",
      actorId: "E004",
      action: "punch",
      targetId: "E004",
      occurredAt: "2026-12-10T00:00:00.000Z",
      detail: "",
    });
    const json = JSON.stringify(
      exportBackup(source.store, new Date("2026-12-14T00:00:00Z")),
    );
    const { dependencies, store } = await setupWithTestData();
    await login(dependencies, "E001", testPassword);

    importData(dependencies, store, "E001", json);

    expect(
      auditOf(dependencies).map(({ action, targetId }) => [action, targetId]),
    ).toEqual([
      ["login", "E001"],
      ["punch", "E004"],
      ["data.import", "data"],
    ]);
    expect(auditOf(dependencies).at(-1)).toMatchObject({
      actorId: "E001",
      actorRoles: ["employee", "admin", "executive"],
      detail: "書き出した日時 2026-12-14T00:00:00.000Z、足した監査ログ 1件",
      importedAuditLogs: 1,
    });
    // 読み込んだ記録は別のつながりから始まるが、読み込みの記録で説明がつく。要件 新-7
    expect(verifyAuditChain(auditOf(dependencies)).problems).toEqual([]);
  });

  it("AC-K02 空で始めた最初の管理者が読み込むと、書き出した時と同じ状態に戻り、監査ログは足される", async () => {
    const source = await setupWithTestData();
    await login(source.dependencies, "E004", testPassword);
    const exported = exportBackup(
      source.store,
      new Date("2026-12-14T00:00:00Z"),
    );
    const target = createTestDependencies("2026-12-15T00:00:00Z");
    const { store } = target;
    // 別のブラウザの監査ログの id は重ならない（実際は crypto.randomUUID）
    let sequence = 0;
    const dependencies = {
      ...target.dependencies,
      createId: () => `other-${++sequence}`,
    };
    await createFirstAdmin(dependencies, {
      id: "A001",
      name: "試し 管理",
      password: "kanri-2026",
    });

    importData(dependencies, store, "A001", JSON.stringify(exported));

    const restored = exportBackup(store, new Date("2026-12-15T00:00:00Z"));
    const { auditLogs, ...rest } = restored.collections;
    const { auditLogs: sourceLogs, ...sourceRest } = exported.collections;
    expect(rest).toEqual(sourceRest);
    expect(auditLogs.map((log) => (log as { action: string }).action)).toEqual([
      "firstAdminCreated",
      "login",
      "data.import",
    ]);
    expect(auditLogs).toEqual(expect.arrayContaining([...sourceLogs]));
    await expect(
      login(dependencies, "E004", testPassword),
    ).resolves.toMatchObject({ employee: { id: "E004" } });
  });

  it("AC-I03 システム管理者でない人は読み込めず、データも監査ログも変えない", async () => {
    const { dependencies, store } = await setupWithTestData();
    const before = store.read("employees");

    expect(() =>
      importData(dependencies, store, "E002", JSON.stringify({})),
    ).toThrow(DataManagementError);
    expect(store.read("employees")).toBe(before);
    expect(auditOf(dependencies)).toEqual([]);
  });

  it("AC-I03 読み込めないJSONの時は、監査ログを足さない", async () => {
    const { dependencies, store } = await setupWithTestData();

    expect(() =>
      importData(
        dependencies,
        store,
        "E001",
        JSON.stringify({ format: "other" }),
      ),
    ).toThrow();
    expect(auditOf(dependencies)).toEqual([]);
  });
});

describe("試しのデータへの置き換え", () => {
  it("AC-I03 L-21 I-01 置き換えても前の監査ログを残し、置き換えたことを監査ログに残す", async () => {
    const { dependencies, store } = await setupWithTestData();
    await login(dependencies, "E001", testPassword);

    await resetToTestData(dependencies, store, "E001");

    expect(
      auditOf(dependencies).map(({ action, actorId }) => [action, actorId]),
    ).toEqual([
      ["login", "E001"],
      ["data.reset", "E001"],
    ]);
  });

  it("AC-I03 システム管理者でない人は置き換えられない", async () => {
    const { dependencies, store } = await setupWithTestData();

    await expect(resetToTestData(dependencies, store, "E004")).rejects.toThrow(
      DataManagementError,
    );
    expect(auditOf(dependencies)).toEqual([]);
  });
});
