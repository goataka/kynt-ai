import { loadTestData, testPassword } from "../demo/test-data";
import {
  changePassword,
  login,
  LoginFailedError,
  PasswordRuleError,
  resetPassword,
} from "./auth";
import { createTestDependencies } from "./test-dependencies";

async function setup() {
  const { dependencies, store } = createTestDependencies(
    "2026-12-14T00:00:00Z",
  );
  await loadTestData(store, dependencies.now());
  return dependencies;
}

const actions = (dependencies: Awaited<ReturnType<typeof setup>>) =>
  dependencies.repositories.auditLogs.list().map(({ action }) => action);

describe("login", () => {
  it("AC-J03 正しい番号とパスワードで入れ、監査ログに残る", async () => {
    const dependencies = await setup();

    const user = await login(dependencies, "E009", testPassword);

    expect(user.id).toBe("E009");
    expect(actions(dependencies)).toEqual(["login"]);
  });

  it("AC-J04 違うパスワードや無い番号は、同じ言葉で断り、監査ログに残す", async () => {
    const dependencies = await setup();

    await expect(login(dependencies, "E009", "x")).rejects.toThrow(
      LoginFailedError,
    );
    await expect(login(dependencies, "nobody", testPassword)).rejects.toThrow(
      "番号かパスワードが違います。",
    );
    expect(actions(dependencies)).toEqual(["loginFailed", "loginFailed"]);
  });

  it("AC-J05 パスワードを変えると新しいパスワードだけで入れ、平文は残らない", async () => {
    const dependencies = await setup();

    await changePassword(dependencies, "E009", testPassword, "new-password");

    await expect(login(dependencies, "E009", testPassword)).rejects.toThrow(
      LoginFailedError,
    );
    await expect(
      login(dependencies, "E009", "new-password"),
    ).resolves.toMatchObject({ id: "E009" });
    const saved = dependencies.repositories.credentials.find("E009");
    expect(JSON.stringify(saved)).not.toContain("new-password");
  });

  it.each([
    ["今のパスワードが違う", "wrong", "new-password"],
    ["新しいパスワードが短い", testPassword, "short"],
  ])("%s時は変えない", async (_, current, next) => {
    const dependencies = await setup();
    const before = dependencies.repositories.credentials.find("E009");

    await expect(
      changePassword(dependencies, "E009", current, next),
    ).rejects.toThrow(PasswordRuleError);
    expect(dependencies.repositories.credentials.find("E009")).toBe(before);
  });

  it("AC-J07 システム管理者が再設定すると、新しいパスワードだけで入れ、監査ログに残る", async () => {
    const dependencies = await setup();

    await resetPassword(dependencies, "E001", "E009", "reset-2026");

    await expect(login(dependencies, "E009", testPassword)).rejects.toThrow(
      LoginFailedError,
    );
    await expect(
      login(dependencies, "E009", "reset-2026"),
    ).resolves.toMatchObject({ id: "E009" });
    expect(dependencies.repositories.auditLogs.list()[0]).toMatchObject({
      actorId: "E001",
      action: "passwordReset",
      targetId: "E009",
    });
  });

  it("システム管理者でない人は再設定できない", async () => {
    const dependencies = await setup();

    await expect(
      resetPassword(dependencies, "E009", "E003", "reset-2026"),
    ).rejects.toThrow(PasswordRuleError);
  });

  it("パスワードが発行されていない人は入れない", async () => {
    const dependencies = await setup();
    dependencies.repositories.employees.save({
      id: "new-person",
      name: "試し 五郎",
      department: "営業部",
      managerId: undefined,
      delegateId: undefined,
      roles: ["employee"],
      hireDate: "2026-12-01",
      workStyleId: "W01",
    });

    await expect(login(dependencies, "new-person", "")).rejects.toThrow(
      LoginFailedError,
    );
  });
});
