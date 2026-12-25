import { exportBackup } from "../data/backup";
import { CollectionName, StorageFullError } from "../data/collection-store";
import { loadTestData, testPassword } from "../demo/test-data";
import { verifyAuditChain } from "../domain/audit-chain";
import {
  confirmBySecondAdmin,
  createCredential,
  createFirstAdmin,
  login,
  SecondAdminError,
} from "./auth";
import {
  backupReminderFor,
  changeableOnImport,
  clearForOwnCompany,
  DataManagementError,
  exportData,
  importData,
  isDemoData,
  lastBackedUpAt,
  needsSecondAdmin,
  resetToTestData,
  unchangeableRecords,
} from "./data-management";
import type { Dependencies } from "./dependencies";
import { recordPunch } from "./punch";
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
    // 読み込んだ記録は別のつながりから始まるが、読み込みの記録で説明がつく。要件 I-06
    expect(verifyAuditChain(auditOf(dependencies)).problems).toEqual([]);
  });

  it("AC-I06 前の版（印の無い版）の書き出しを読み込んでも、読み込んだ記録を跡にせず、印を入れる前の記録として数える", async () => {
    const source = await setupWithTestData();
    const exported = exportBackup(
      source.store,
      new Date("2026-12-14T00:00:00Z"),
    );
    const oldLog = {
      id: "old-version",
      actorId: "E004",
      action: "punch",
      targetId: "E004",
      occurredAt: "2026-12-10T00:00:00.000Z",
      detail: "",
    };
    const json = JSON.stringify({
      ...exported,
      collections: {
        ...exported.collections,
        auditLogs: [oldLog, { ...oldLog, id: "old-2" }],
      },
    });
    const { dependencies, store } = await setupWithTestData();
    await login(dependencies, "E001", testPassword);

    importData(dependencies, store, "E001", json);
    recordPunch(dependencies, {
      employeeId: "E001",
      kind: "clockIn",
      location: "office",
    });

    const report = verifyAuditChain(auditOf(dependencies));
    expect(report.problems).toEqual([]);
    expect(report.legacyCount).toBe(2);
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
      companyName: "試し株式会社",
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

describe("データの書き出し", () => {
  it("AC-K17 I-01 書き出しを監査ログに残し、その記録も書き出すファイルに入る", async () => {
    const { dependencies, store } = await setupWithTestData();
    await login(dependencies, "E001", testPassword);

    const { backup, recorded } = exportData(dependencies, store, "E001");

    expect(recorded).toBe(true);
    const log = auditOf(dependencies).at(-1);
    expect(log).toMatchObject({
      actorId: "E001",
      action: "data.export",
      targetId: "data",
      detail: "すべてのデータをJSONで書き出した",
    });
    expect(
      (backup.collections.auditLogs as readonly { id: string }[]).map(
        ({ id }) => id,
      ),
    ).toContain(log?.id);
    expect(lastBackedUpAt(dependencies)).toBe(log?.occurredAt);
  });

  it("AC-K17 システム管理者でない人は書き出せない", async () => {
    const { dependencies, store } = await setupWithTestData();
    expect(() => exportData(dependencies, store, "E004")).toThrow(
      DataManagementError,
    );
  });

  it("AC-K17 AC-K14 保存の容量がいっぱいでも書き出せ、記録を残せなかったことを返す", async () => {
    const { dependencies, store } = await setupWithTestData();
    const full: Dependencies = {
      ...dependencies,
      repositories: {
        ...dependencies.repositories,
        auditLogs: {
          ...dependencies.repositories.auditLogs,
          append: () => {
            throw new StorageFullError();
          },
        },
      },
    };

    const { backup, recorded } = exportData(full, store, "E001");

    expect(recorded).toBe(false);
    expect(backup.collections.employees.length).toBeGreaterThan(0);
  });
});

describe("書き出しの促し", () => {
  const e001 = (dependencies: Dependencies) =>
    dependencies.repositories.employees.list().find(({ id }) => id === "E001")!;
  const e004 = (dependencies: Dependencies) =>
    dependencies.repositories.employees.list().find(({ id }) => id === "E004")!;

  it("AC-K18 使い始めてから6日たっても書き出していなければ、システム管理者にだけ促す", async () => {
    const { dependencies, setNow } = await setupWithTestData();
    await login(dependencies, "E001", testPassword);
    expect(backupReminderFor(dependencies, e001(dependencies))).toBeUndefined();

    setNow("2026-12-19T23:59:00Z");
    expect(backupReminderFor(dependencies, e001(dependencies))).toBeUndefined();

    setNow("2026-12-20T00:00:00Z");
    expect(backupReminderFor(dependencies, e001(dependencies))).toMatch(
      /^データを使い始めてから6日、一度も書き出していません。.*Safari は7日間使わないとデータを消します。.*「JSONで書き出す」/,
    );
    expect(backupReminderFor(dependencies, e004(dependencies))).toBeUndefined();
  });

  it("AC-K18 書き出すと消え、最後に書き出してから6日たつとまた促す", async () => {
    const { dependencies, store, setNow } = await setupWithTestData();
    await login(dependencies, "E001", testPassword);
    setNow("2026-12-30T00:00:00Z");
    exportData(dependencies, store, "E001");
    expect(backupReminderFor(dependencies, e001(dependencies))).toBeUndefined();

    setNow("2027-01-05T00:00:00Z");
    expect(backupReminderFor(dependencies, e001(dependencies))).toMatch(
      /^最後に書き出してから6日たちました。/,
    );
  });

  it("AC-K18 読み込みと試しのデータへの置き換えも、手元にファイルがあるとして数える", async () => {
    const { dependencies, store, setNow } = await setupWithTestData();
    await login(dependencies, "E001", testPassword);
    setNow("2026-12-30T00:00:00Z");
    await resetToTestData(dependencies, store, "E001");
    expect(backupReminderFor(dependencies, e001(dependencies))).toBeUndefined();
  });

  it("AC-K18 監査ログが無ければ促さない", async () => {
    const { dependencies, setNow } = await setupWithTestData();
    setNow("2027-03-01T00:00:00Z");
    expect(backupReminderFor(dependencies, e001(dependencies))).toBeUndefined();
  });
});

describe("自社で始め直す", () => {
  it("AC-K35 監査ログのほかを消して最初の登録に戻し、消したことを監査ログに残す", async () => {
    const { dependencies, store } = await setupWithTestData();
    await login(dependencies, "E001", testPassword);

    clearForOwnCompany(dependencies, store, "E001");

    expect(dependencies.repositories.employees.list()).toEqual([]);
    expect(dependencies.repositories.credentials.find("E001")).toBeUndefined();
    expect(auditOf(dependencies).map(({ action }) => action)).toEqual([
      "login",
      "data.cleared",
    ]);
  });

  it("AC-K35 システム管理者でない人は消せない", async () => {
    const { dependencies, store } = await setupWithTestData();
    const before = store.read("employees");

    expect(() => clearForOwnCompany(dependencies, store, "E004")).toThrow(
      DataManagementError,
    );
    expect(store.read("employees")).toBe(before);
  });
});

describe("L-21 自社で使い始めた後の記録は消せない", () => {
  async function setupOwnCompany() {
    const context = createTestDependencies("2026-12-15T00:00:00Z");
    await createFirstAdmin(context.dependencies, {
      companyName: "試し商店",
      id: "A001",
      name: "試し 管理",
      password: "kanri-2026",
    });
    return context;
  }

  it("AC-K35 L-21 自社で登録した後は、消せず、データも監査ログも変えない", async () => {
    const { dependencies, store } = await setupOwnCompany();
    const before = store.read("employees");
    const logs = auditOf(dependencies).length;

    expect(() => clearForOwnCompany(dependencies, store, "A001")).toThrow(
      DataManagementError,
    );
    expect(store.read("employees")).toBe(before);
    expect(auditOf(dependencies)).toHaveLength(logs);
  });

  it("AC-I03 L-21 自社で登録した後は、試しのデータで置き換えられない", async () => {
    const { dependencies, store } = await setupOwnCompany();
    const before = store.read("employees");

    await expect(resetToTestData(dependencies, store, "A001")).rejects.toThrow(
      DataManagementError,
    );
    expect(store.read("employees")).toBe(before);
  });

  it("AC-K35 試しのデータの時だけ、試しのデータと分かる", async () => {
    const own = await setupOwnCompany();
    const demo = await setupWithTestData();

    expect(isDemoData(own.dependencies)).toBe(false);
    expect(isDemoData(demo.dependencies)).toBe(true);
  });
});

describe("L-21 自社の記録を、読み込みで減らさない", () => {
  async function setupOwnCompanyWithPunch() {
    const context = createTestDependencies("2026-12-15T00:00:00Z");
    await createFirstAdmin(context.dependencies, {
      companyName: "試し商店",
      id: "A001",
      name: "試し 管理",
      password: "kanri-2026",
    });
    recordPunch(context.dependencies, {
      employeeId: "A001",
      kind: "clockIn",
      location: "office",
    });
    return context;
  }

  async function demoBackup() {
    const source = await setupWithTestData();
    return JSON.stringify(
      exportBackup(source.store, new Date("2026-12-15T00:00:00Z")),
    );
  }

  it("AC-K36 L-21 自社の打刻がある時は、試しのデータのファイルを読み込まず、データも監査ログも変えない", async () => {
    const { dependencies, store } = await setupOwnCompanyWithPunch();
    const before = store.read("punches");
    const logs = auditOf(dependencies).length;
    const backup = await demoBackup();

    expect(() => importData(dependencies, store, "A001", backup)).toThrow(
      /試しのデータのファイルは、自社で使い始めた後は読み込めません/,
    );
    expect(store.read("punches")).toBe(before);
    expect(auditOf(dependencies)).toHaveLength(logs);
  });

  it("AC-K36 L-21 今ある打刻が入っていないファイルは読み込まない", async () => {
    const { dependencies, store } = await setupOwnCompanyWithPunch();
    const older = exportBackup(store, new Date("2026-12-15T00:00:00Z"));
    const withoutPunch = JSON.stringify({
      ...older,
      collections: { ...older.collections, punches: [] },
    });
    const before = store.read("punches");

    expect(() => importData(dependencies, store, "A001", withoutPunch)).toThrow(
      /今ある打刻の記録が入っていない/,
    );
    expect(store.read("punches")).toBe(before);
  });

  it("AC-K36 今ある記録をすべて含む自社のファイルは読み込める", async () => {
    const { dependencies, store } = await setupOwnCompanyWithPunch();
    const current = JSON.stringify(
      exportBackup(store, new Date("2026-12-15T00:00:00Z")),
    );

    importData(dependencies, store, "A001", current);

    expect(store.read("punches")).toHaveLength(1);
    expect(auditOf(dependencies).at(-1)?.action).toBe("data.import");
  });

  function backupWith(
    store: ReturnType<typeof createTestDependencies>["store"],
    change: (
      collections: Record<
        "punches" | "monthlyCloses" | "requests",
        Record<string, unknown>[]
      >,
    ) => void,
  ) {
    const backup = exportBackup(store, new Date("2026-12-15T00:00:00Z"));
    const collections = structuredClone(
      backup.collections,
    ) as unknown as Record<
      "punches" | "monthlyCloses" | "requests",
      Record<string, unknown>[]
    >;
    change(collections);
    return JSON.stringify({ ...backup, collections });
  }

  it("AC-K38 L-21 今ある打刻の時刻を書き換えたファイルは読み込まず、データも監査ログも変えない", async () => {
    const { dependencies, store } = await setupOwnCompanyWithPunch();
    const edited = backupWith(store, (collections) => {
      collections.punches = collections.punches.map((punch) => ({
        ...punch,
        punchedAt: "2026-12-14T23:00:00.000Z",
      }));
    });
    const before = store.read("punches");
    const logs = auditOf(dependencies).length;

    expect(() => importData(dependencies, store, "A001", edited)).toThrow(
      /今ある打刻が書き換えられている/,
    );
    expect(store.read("punches")).toBe(before);
    expect(auditOf(dependencies)).toHaveLength(logs);
  });

  it("AC-K38 L-21 締めた月の記録を書き換えたファイルは読み込まない", async () => {
    const { dependencies, store } = await setupOwnCompanyWithPunch();
    store.write("monthlyCloses", [
      {
        id: "A001-2026-11",
        employeeId: "A001",
        month: "2026-11",
        stage: "closed",
        updatedAt: "2026-12-01T00:00:00.000Z",
        updatedBy: "A001",
      },
    ]);
    const reopened = backupWith(store, (collections) => {
      collections.monthlyCloses = collections.monthlyCloses.map((close) => ({
        ...close,
        stage: "open",
      }));
    });

    expect(() => importData(dependencies, store, "A001", reopened)).toThrow(
      /今ある締めた月の記録が書き換えられている/,
    );
    expect(store.read("monthlyCloses")).toMatchObject([{ stage: "closed" }]);
  });

  it("AC-A17 L-21 締めた月の欠勤と決めた日を消す、変える、足すファイルは読み込まず、締めていない月の日は変わってよい", async () => {
    const { dependencies, store } = await setupOwnCompanyWithPunch();
    const decision = (date: string) => ({
      id: `A001:${date}`,
      employeeId: "A001",
      date,
      decidedBy: "A001",
      decidedAt: "2026-12-01T00:00:00.000Z",
    });
    store.write("monthlyCloses", [
      {
        id: "A001-2026-11",
        employeeId: "A001",
        month: "2026-11",
        stage: "closed",
        updatedAt: "2026-12-01T00:00:00.000Z",
        updatedBy: "A001",
      },
    ]);
    store.write("absenceDecisions", [decision("2026-11-10")]);
    const withDecisions = (list: unknown[]) => {
      const backup = exportBackup(store, new Date("2026-12-15T00:00:00Z"));
      return JSON.stringify({
        ...backup,
        collections: { ...backup.collections, absenceDecisions: list },
      });
    };

    for (const list of [
      [],
      [{ ...decision("2026-11-10"), decidedBy: "A002" }],
      [decision("2026-11-10"), decision("2026-11-11")],
    ]) {
      expect(() =>
        importData(dependencies, store, "A001", withDecisions(list)),
      ).toThrow(/締めた月の欠勤と決めた日が変わっている/);
      expect(store.read("absenceDecisions")).toEqual([decision("2026-11-10")]);
    }

    importData(
      dependencies,
      store,
      "A001",
      withDecisions([decision("2026-11-10"), decision("2026-12-10")]),
    );
    expect(store.read("absenceDecisions")).toHaveLength(2);
  });

  function requestOf(status: string) {
    return {
      id: `R-${status}`,
      applicantId: "A001",
      kind: "overtime",
      targetDate: "2026-12-14",
      reason: "月末の集計",
      correctedPunch: undefined,
      plannedMinutes: 60,
      status,
      requestedAt: "2026-12-14T01:00:00.000Z",
      deciderId: status === "pending" ? undefined : "A001",
      decidedAt: status === "pending" ? undefined : "2026-12-14T02:00:00.000Z",
      decisionComment: "",
    };
  }

  it("AC-K38 L-21 承認した申請を書き換えたファイルは読み込まない", async () => {
    const { dependencies, store } = await setupOwnCompanyWithPunch();
    store.write("requests", [requestOf("approved")]);
    const edited = backupWith(store, (collections) => {
      collections.requests = collections.requests.map((request) => ({
        ...request,
        plannedMinutes: 600,
      }));
    });

    expect(() => importData(dependencies, store, "A001", edited)).toThrow(
      /今ある判断した申請が書き換えられている/,
    );
    expect(store.read("requests")).toMatchObject([{ plannedMinutes: 60 }]);
  });

  it("AC-K38 承認待ちの申請は、中身が違うファイルでも読み込める", async () => {
    const { dependencies, store } = await setupOwnCompanyWithPunch();
    store.write("requests", [requestOf("pending")]);
    const decided = backupWith(store, (collections) => {
      collections.requests = collections.requests.map((request) => ({
        ...request,
        reason: "月末の集計と棚卸し",
      }));
    });

    importData(dependencies, store, "A001", decided);

    expect(store.read("requests")).toMatchObject([
      { reason: "月末の集計と棚卸し" },
    ]);
  });

  it("AC-K38 項目の並び順が違うだけのファイルは読み込める", async () => {
    const { dependencies, store } = await setupOwnCompanyWithPunch();
    const reordered = backupWith(store, (collections) => {
      collections.punches = collections.punches.map((punch) =>
        Object.fromEntries(Object.entries(punch).toReversed()),
      );
    });

    importData(dependencies, store, "A001", reordered);

    expect(auditOf(dependencies).at(-1)?.action).toBe("data.import");
  });
});

describe("D-007 読み込みで変えられない記録の分け方", () => {
  it("AC-K38 どの記録の種類も、変えられないか変わってよいかのどちらか1つに分けてある", () => {
    const fixed = unchangeableRecords.map(({ name }) => name);
    const changeable = Object.keys(changeableOnImport);

    Object.values(CollectionName).forEach((name) => {
      expect([fixed.includes(name), changeable.includes(name)]).toContain(true);
      expect(fixed.includes(name) && changeable.includes(name)).toBe(false);
    });
  });
});

describe("L-21 AC-K65 自社のデータの置き換えの、2人目のシステム管理者の確かめ", () => {
  async function setupTwoAdmins() {
    const context = createTestDependencies("2026-12-15T00:00:00Z");
    await createFirstAdmin(context.dependencies, {
      companyName: "試し商店",
      id: "A001",
      name: "試し 管理",
      password: "kanri-2026",
    });
    const { employees, credentials } = context.dependencies.repositories;
    const first = employees.list().find(({ id }) => id === "A001")!;
    employees.save({ ...first, id: "A002", name: "試し 次長" });
    credentials.save(
      await createCredential("A002", "jicho-2026", "2026-12-15T00:00:00Z"),
    );
    const json = JSON.stringify(
      exportData(context.dependencies, context.store, "A001").backup,
    );
    return { ...context, json };
  }

  it("L-21 AC-K65 ほかの管理者がいる自社のデータは、確かめが無いと置き換えず、データを変えない", async () => {
    const { dependencies, store, json } = await setupTwoAdmins();
    expect(needsSecondAdmin(dependencies, "A001")).toBe(true);
    const before = store.read("employees");
    expect(() => importData(dependencies, store, "A001", json)).toThrow(
      "ほかのシステム管理者の確かめ",
    );
    expect(store.read("employees")).toBe(before);
  });

  it("L-21 AC-K65 ほかの管理者の番号とパスワードで確かめると置き換え、監査ログに確かめた人を残す", async () => {
    const { dependencies, store, json } = await setupTwoAdmins();
    const confirmation = await confirmBySecondAdmin(
      dependencies,
      "A001",
      "A002",
      "jicho-2026",
    );
    importData(dependencies, store, "A001", json, confirmation);
    // 印は1回限りで、使い回すと断る
    expect(() =>
      importData(dependencies, store, "A001", json, confirmation),
    ).toThrow("ほかのシステム管理者の確かめ");
    const logs = auditOf(dependencies);
    expect(
      logs.some(
        (l) =>
          l.action === "secondAdminConfirmed" &&
          l.actorId === "A001" &&
          l.targetId === "A002",
      ),
    ).toBe(true);
    expect(logs.at(-1)?.detail).toContain("確かめた人 A002");
  });

  it("AC-K65 自分の番号や違うパスワードでは確かめられず、ログインの失敗として残す", async () => {
    const { dependencies } = await setupTwoAdmins();
    await expect(
      confirmBySecondAdmin(dependencies, "A001", "A001", "kanri-2026"),
    ).rejects.toThrow(SecondAdminError);
    await expect(
      confirmBySecondAdmin(dependencies, "A001", "A002", "wrong-pass"),
    ).rejects.toThrow(SecondAdminError);
    expect(
      auditOf(dependencies).filter(
        (l) => l.action === "loginFailed" && l.targetId === "A002",
      ),
    ).toHaveLength(1);
  });

  it("AC-K65 管理者が1人の会社と、試しのデータは、今までどおり確かめを求めない", async () => {
    const demo = await setupWithTestData();
    expect(needsSecondAdmin(demo.dependencies, "E001")).toBe(false);
    const context = createTestDependencies("2026-12-15T00:00:00Z");
    await createFirstAdmin(context.dependencies, {
      companyName: "試し商店",
      id: "A001",
      name: "試し 管理",
      password: "kanri-2026",
    });
    expect(needsSecondAdmin(context.dependencies, "A001")).toBe(false);
  });
});
