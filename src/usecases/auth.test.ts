import { StorageFullError } from "../data/collection-store";
import { loadTestData, testPassword } from "../demo/test-data";
import {
  changePassword,
  createFirstAdmin,
  mustChangePassword,
  loggableLoginId,
  login,
  LoginFailedError,
  loginUnrecordedMessage,
  logout,
  maxLoggedLoginIdLength,
  PasswordRuleError,
  resetPassword,
} from "./auth";
import type { Dependencies } from "./dependencies";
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

    const { employee: user } = await login(dependencies, "E009", testPassword);

    expect(user.id).toBe("E009");
    expect(actions(dependencies)).toEqual(["login"]);
  });

  it("AC-J04 違うパスワードや無い番号は、同じ言葉で断り、監査ログに残す", async () => {
    const dependencies = await setup();

    await expect(login(dependencies, "E009", "x")).rejects.toThrow(
      LoginFailedError,
    );
    await expect(login(dependencies, "nobody", testPassword)).rejects.toThrow(
      "従業員番号かパスワードが違います。",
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
    ).resolves.toMatchObject({ employee: { id: "E009" } });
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
    ).resolves.toMatchObject({ employee: { id: "E009" } });
    expect(dependencies.repositories.auditLogs.list()[0]).toMatchObject({
      actorId: "E001",
      action: "passwordReset",
      targetId: "E009",
    });
  });

  it("AC-K34 再設定で発行したパスワードは仮のもので、本人が変えると仮でなくなる", async () => {
    const dependencies = await setup();
    expect(mustChangePassword(dependencies, "E009")).toBe(false);

    await resetPassword(dependencies, "E001", "E009", "reset-2026");
    expect(mustChangePassword(dependencies, "E009")).toBe(true);

    await changePassword(dependencies, "E009", "reset-2026", "jibun-2026");
    expect(mustChangePassword(dependencies, "E009")).toBe(false);
  });

  it("AC-K34 新しいパスワードが今と同じ時は変えない", async () => {
    const dependencies = await setup();
    await resetPassword(dependencies, "E001", "E009", "reset-2026");

    await expect(
      changePassword(dependencies, "E009", "reset-2026", "reset-2026"),
    ).rejects.toThrow(PasswordRuleError);
    expect(mustChangePassword(dependencies, "E009")).toBe(true);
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

describe("ログインの失敗の守り", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("AC-J04 無い番号でも、ある番号と同じようにハッシュを1回計算してから断る", async () => {
    const dependencies = await setup();
    const deriveBits = vi.spyOn(crypto.subtle, "deriveBits");

    await expect(login(dependencies, "E009", "wrong-pass")).rejects.toThrow(
      LoginFailedError,
    );
    const withId = deriveBits.mock.calls.length;
    await expect(login(dependencies, "nobody", "wrong-pass")).rejects.toThrow(
      LoginFailedError,
    );

    expect(withId).toBe(1);
    expect(deriveBits.mock.calls.length - withId).toBe(1);
  });

  it("AC-J04 ログインの失敗で入れられた番号は、32文字までにし、英数字とハイフンのほかは ? にして残す", async () => {
    const dependencies = await setup();
    const typed = `=HYPERLINK("x")${"A".repeat(40)}`;

    await expect(login(dependencies, typed, "x")).rejects.toThrow(
      LoginFailedError,
    );

    const [log] = dependencies.repositories.auditLogs.list();
    expect(log?.actorId).toHaveLength(maxLoggedLoginIdLength);
    expect(log?.actorId).toMatch(/^\?HYPERLINK\?\?x\?\?A+$/);
    expect(log?.targetId).toBe(log?.actorId);
  });

  it("AC-J04 ある番号でパスワードが違う時は、その番号のまま残す", async () => {
    const dependencies = await setup();

    await expect(login(dependencies, "E009", "x")).rejects.toThrow(
      LoginFailedError,
    );

    expect(dependencies.repositories.auditLogs.list()).toMatchObject([
      { action: "loginFailed", actorId: "E009", targetId: "E009" },
    ]);
  });

  it.each([
    ["英数字とハイフンはそのまま", "E-009", "E-009"],
    ["空は ? にする", "", "?"],
    ["ほかの文字は ? にする", "試@1", "??1"],
  ])("%s", (_, typed, expected) => {
    expect(loggableLoginId(typed)).toBe(expected);
  });
});

describe("AC-K14 保存の容量がいっぱいでもログインできる", () => {
  /** 監査ログの書き込みだけが、容量がいっぱいで失敗する保存先 */
  async function setupFull() {
    const dependencies = await setup();
    const { auditLogs } = dependencies.repositories;
    const full: Dependencies = {
      ...dependencies,
      repositories: {
        ...dependencies.repositories,
        auditLogs: {
          ...auditLogs,
          append: () => {
            throw new StorageFullError();
          },
        },
      },
    };
    return { dependencies, full };
  }

  it("AC-K14 J-03 監査ログを残せない時もログインでき、残せなかったことを返す", async () => {
    const { dependencies, full } = await setupFull();

    const result = await login(full, "E009", testPassword);

    expect(result).toMatchObject({ employee: { id: "E009" }, recorded: false });
    expect(dependencies.repositories.auditLogs.list()).toEqual([]);
    expect(loginUnrecordedMessage).toMatch(
      /ログインの記録を残せませんでした。.*消えていません。.*JSONで書き出す.*容量が満ちた時/,
    );
  });

  it("AC-K14 AC-J04 違うパスワードは容量がいっぱいでも断り、記録を残せなかったことも出す", async () => {
    const { full } = await setupFull();

    await expect(login(full, "E009", "x")).rejects.toThrow(
      /^従業員番号かパスワードが違います。保存の容量がいっぱいのため、ログインの失敗の記録は残せませんでした。$/,
    );
  });

  it("AC-K14 ログアウトも、記録を残せない時は false を返して通す", async () => {
    const { dependencies, full } = await setupFull();

    expect(logout(full, "E009")).toBe(false);
    expect(logout(dependencies, "E009")).toBe(true);
  });

  it("AC-K14 容量のほかの誤りは、そのまま投げる", async () => {
    const dependencies = await setup();
    const broken: Dependencies = {
      ...dependencies,
      repositories: {
        ...dependencies.repositories,
        auditLogs: {
          ...dependencies.repositories.auditLogs,
          append: () => {
            throw new Error("壊れた");
          },
        },
      },
    };

    await expect(login(broken, "E009", testPassword)).rejects.toThrow("壊れた");
  });
});

describe("AC-K33 会社と最初の管理者の登録", () => {
  const admin = {
    companyName: "試し商店",
    id: "A001",
    name: "試し 管理",
    password: "kanri-2026",
  };

  it("会社名を残し、管理者が自分で決めたパスワードは仮にしない", async () => {
    const { dependencies } = createTestDependencies("2026-12-15T00:00:00Z");

    await createFirstAdmin(dependencies, admin);

    expect(dependencies.repositories.settings.get().companyName).toBe(
      "試し商店",
    );
    expect(mustChangePassword(dependencies, "A001")).toBe(false);
  });

  it("会社の名前が無い時は登録しない", async () => {
    const { dependencies } = createTestDependencies("2026-12-15T00:00:00Z");

    await expect(
      createFirstAdmin(dependencies, { ...admin, companyName: "  " }),
    ).rejects.toThrow();
    expect(dependencies.repositories.employees.list()).toEqual([]);
  });
});

describe("ログインの失敗が続いた時の一時的な停止（K-29）", () => {
  async function setupWithClock() {
    const { dependencies, store, setNow } = createTestDependencies(
      "2026-12-14T00:00:00Z",
    );
    await loadTestData(store, dependencies.now());
    // 試しのデータのパスワードを決めた時より後に試す
    setNow("2026-12-14T00:00:10Z");
    return { dependencies, setNow };
  }
  const failFiveTimes = async (dependencies: Dependencies) => {
    for (let i = 0; i < 5; i += 1) {
      await expect(login(dependencies, "E009", "wrong-pass")).rejects.toThrow(
        LoginFailedError,
      );
    }
  };

  it("AC-K64: 同じ番号で失敗が5回続くと、正しいパスワードでも15分止め、止めた試みを監査ログに残す", async () => {
    const { dependencies, setNow } = await setupWithClock();
    await failFiveTimes(dependencies);
    await expect(login(dependencies, "E009", testPassword)).rejects.toThrow(
      "ログインの失敗が続いたため、この番号のログインを15分止めています。09:15より後にもう一度試すか",
    );
    expect(actions(dependencies).at(-1)).toBe("loginLocked");
    setNow("2026-12-14T00:16:00Z");
    const { employee } = await login(dependencies, "E009", testPassword);
    expect(employee.id).toBe("E009");
  });

  it("AC-K64: 4回までの失敗と、ほかの番号の失敗では止めない。成功すると数え直す", async () => {
    const { dependencies } = await setupWithClock();
    for (let i = 0; i < 4; i += 1) {
      await expect(login(dependencies, "E009", "wrong-pass")).rejects.toThrow(
        LoginFailedError,
      );
    }
    await expect(login(dependencies, "E008", "wrong-pass")).rejects.toThrow(
      LoginFailedError,
    );
    await login(dependencies, "E009", testPassword);
    await expect(login(dependencies, "E009", "wrong-pass")).rejects.toThrow(
      LoginFailedError,
    );
    await login(dependencies, "E009", testPassword);
  });

  it("AC-K64: システム管理者が仮のパスワードを発行すると、止めていても入れる", async () => {
    const { dependencies, setNow } = await setupWithClock();
    await failFiveTimes(dependencies);
    setNow("2026-12-14T00:01:00Z");
    await resetPassword(dependencies, "E001", "E009", "reset-2026");
    const { employee } = await login(dependencies, "E009", "reset-2026");
    expect(employee.id).toBe("E009");
  });
});
