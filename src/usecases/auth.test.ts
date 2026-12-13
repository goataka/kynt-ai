import { demoPassword, loadDemoData } from "../demo/demo-data";
import {
  changePassword,
  login,
  LoginFailedError,
  PasswordRuleError,
  resetPassword,
} from "./auth";
import { createTestDependencies } from "./test-dependencies";

async function setup() {
  const { dependencies } = createTestDependencies("2026-12-14T00:00:00Z");
  await loadDemoData(dependencies);
  return dependencies;
}

const actions = (dependencies: Awaited<ReturnType<typeof setup>>) =>
  dependencies.repositories.auditLogs.list().map(({ action }) => action);

describe("login", () => {
  it("AC-J03 正しい番号とパスワードで入れ、監査ログに残る", async () => {
    const dependencies = await setup();

    const user = await login(dependencies, "demo-employee", demoPassword);

    expect(user.id).toBe("demo-employee");
    expect(actions(dependencies)).toEqual(["login"]);
  });

  it("AC-J04 違うパスワードや無い番号は、同じ言葉で断り、監査ログに残す", async () => {
    const dependencies = await setup();

    await expect(login(dependencies, "demo-employee", "x")).rejects.toThrow(
      LoginFailedError,
    );
    await expect(login(dependencies, "nobody", demoPassword)).rejects.toThrow(
      "番号かパスワードが違います。",
    );
    expect(actions(dependencies)).toEqual(["loginFailed", "loginFailed"]);
  });

  it("AC-J05 パスワードを変えると新しいパスワードだけで入れ、平文は残らない", async () => {
    const dependencies = await setup();

    await changePassword(
      dependencies,
      "demo-employee",
      demoPassword,
      "new-password",
    );

    await expect(
      login(dependencies, "demo-employee", demoPassword),
    ).rejects.toThrow(LoginFailedError);
    await expect(
      login(dependencies, "demo-employee", "new-password"),
    ).resolves.toMatchObject({ id: "demo-employee" });
    const saved = dependencies.repositories.credentials.find("demo-employee");
    expect(JSON.stringify(saved)).not.toContain("new-password");
  });

  it.each([
    ["今のパスワードが違う", "wrong", "new-password"],
    ["新しいパスワードが短い", demoPassword, "short"],
  ])("%s時は変えない", async (_, current, next) => {
    const dependencies = await setup();
    const before = dependencies.repositories.credentials.find("demo-employee");

    await expect(
      changePassword(dependencies, "demo-employee", current, next),
    ).rejects.toThrow(PasswordRuleError);
    expect(dependencies.repositories.credentials.find("demo-employee")).toBe(
      before,
    );
  });

  it("AC-J07 システム管理者が再設定すると、新しいパスワードだけで入れ、監査ログに残る", async () => {
    const dependencies = await setup();

    await resetPassword(
      dependencies,
      "demo-admin",
      "demo-employee",
      "reset-2026",
    );

    await expect(
      login(dependencies, "demo-employee", demoPassword),
    ).rejects.toThrow(LoginFailedError);
    await expect(
      login(dependencies, "demo-employee", "reset-2026"),
    ).resolves.toMatchObject({ id: "demo-employee" });
    expect(dependencies.repositories.auditLogs.list()[0]).toMatchObject({
      actorId: "demo-admin",
      action: "passwordReset",
      targetId: "demo-employee",
    });
  });

  it("システム管理者でない人は再設定できない", async () => {
    const dependencies = await setup();

    await expect(
      resetPassword(dependencies, "demo-employee", "demo-hr", "reset-2026"),
    ).rejects.toThrow(PasswordRuleError);
  });

  it("パスワードが発行されていない人は入れない", async () => {
    const { dependencies } = createTestDependencies("2026-12-14T00:00:00Z");
    await loadDemoData(dependencies);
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
