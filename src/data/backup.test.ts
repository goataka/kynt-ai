import { exportBackup, importBackup } from "./backup";
import { createMemoryStore } from "./memory/memory-store";

describe("バックアップ", () => {
  it("AC-K02 書き出したJSONを別の保存先に読み込むと同じデータになる", () => {
    const source = createMemoryStore();
    source.write("employees", [{ id: "e1" }]);
    source.write("punches", [{ id: "p1" }]);
    const json = JSON.stringify(
      exportBackup(source, new Date("2026-12-14T00:00:00Z")),
    );
    const target = createMemoryStore();

    importBackup(target, json);

    expect(target.read("employees")).toEqual([{ id: "e1" }]);
    expect(target.read("punches")).toEqual([{ id: "p1" }]);
    expect(target.read("auditLogs")).toEqual([]);
  });

  it("AC-K05 版1のJSONは、移行した月の合計と月の締めを空にして読み込む", () => {
    const source = createMemoryStore();
    source.write("employees", [{ id: "e1" }]);
    source.write("monthlyRecords", [{ id: "old" }]);
    const backup = exportBackup(source, new Date("2026-12-14T00:00:00Z"));
    const {
      monthlyRecords: _records,
      monthlyCloses: _closes,
      ...older
    } = backup.collections;
    const target = createMemoryStore();

    importBackup(
      target,
      JSON.stringify({ ...backup, schemaVersion: 1, collections: older }),
    );

    expect(target.read("employees")).toEqual([{ id: "e1" }]);
    expect(target.read("monthlyRecords")).toEqual([]);
    expect(target.read("monthlyCloses")).toEqual([]);
  });

  it("今の版で集まりが欠けたJSONは読み込まない", () => {
    const source = createMemoryStore();
    const backup = exportBackup(source, new Date("2026-12-14T00:00:00Z"));
    const { monthlyRecords: _, ...broken } = backup.collections;

    expect(() =>
      importBackup(
        createMemoryStore(),
        JSON.stringify({ ...backup, collections: broken }),
      ),
    ).toThrow("足りない");
  });

  it.each([
    ["形式が違う", { format: "other" }],
    ["版が違う", { format: "kynt-ai-backup", schemaVersion: 99 }],
    [
      "集まりが足りない",
      { format: "kynt-ai-backup", schemaVersion: 1, collections: {} },
    ],
  ])("%s JSONは読み込まない", (_, backup) => {
    const store = createMemoryStore();

    expect(() => importBackup(store, JSON.stringify(backup))).toThrow();
  });

  const log = (id: string) => ({
    id,
    actorId: "E001",
    action: "punch",
    targetId: "E001",
    occurredAt: "2026-12-01T00:00:00.000Z",
    detail: "",
  });

  it("AC-I03 L-21 読み込んでも今の監査ログを残し、JSONにあって今に無いものだけを後ろに足す", () => {
    const source = createMemoryStore();
    source.write("employees", [{ id: "e1" }]);
    source.write("auditLogs", [log("a"), log("b"), log("c")]);
    const json = JSON.stringify(
      exportBackup(source, new Date("2026-12-14T00:00:00Z")),
    );
    const target = createMemoryStore();
    target.write("employees", [{ id: "other" }]);
    target.write("auditLogs", [log("b"), log("x")]);

    const result = importBackup(target, json);

    expect(target.read("employees")).toEqual([{ id: "e1" }]);
    expect(
      target.read<{ id: string }>("auditLogs").map(({ id }) => id),
    ).toEqual(["b", "x", "a", "c"]);
    expect(result).toEqual({
      exportedAt: "2026-12-14T00:00:00.000Z",
      addedAuditLogs: 2,
    });
  });

  it("AC-I03 同じJSONを2回読み込んでも、監査ログは重ならない", () => {
    const source = createMemoryStore();
    source.write("auditLogs", [log("a")]);
    const json = JSON.stringify(
      exportBackup(source, new Date("2026-12-14T00:00:00Z")),
    );
    const target = createMemoryStore();

    importBackup(target, json);
    const second = importBackup(target, json);

    expect(target.read("auditLogs")).toEqual([log("a")]);
    expect(second.addedAuditLogs).toBe(0);
  });

  it("AC-I03 JSONの中の id の無い監査ログは足さない", () => {
    const source = createMemoryStore();
    const backup = exportBackup(source, new Date("2026-12-14T00:00:00Z"));
    const target = createMemoryStore();
    target.write("auditLogs", [log("x")]);

    importBackup(
      target,
      JSON.stringify({
        ...backup,
        collections: {
          ...backup.collections,
          auditLogs: [null, "text", { action: "punch" }, log("a")],
        },
      }),
    );

    expect(target.read("auditLogs")).toEqual([log("x"), log("a")]);
  });

  it("AC-K02 空の保存先に読み込むと、監査ログも含めて同じデータになる", () => {
    const source = createMemoryStore();
    source.write("employees", [{ id: "e1" }]);
    source.write("auditLogs", [log("a"), log("b")]);
    const json = JSON.stringify(
      exportBackup(source, new Date("2026-12-14T00:00:00Z")),
    );
    const target = createMemoryStore();

    importBackup(target, json);

    expect(
      exportBackup(target, new Date("2026-12-14T00:00:00Z")).collections,
    ).toEqual(
      exportBackup(source, new Date("2026-12-14T00:00:00Z")).collections,
    );
  });

  it("AC-I03 読み込めないJSONの時は、今の監査ログも変えない", () => {
    const target = createMemoryStore();
    target.write("auditLogs", [log("x")]);

    expect(() =>
      importBackup(target, JSON.stringify({ format: "other" })),
    ).toThrow();
    expect(target.read("auditLogs")).toEqual([log("x")]);
  });
});

describe("JSONとして読めないファイル（使いやすさの見直し2）", () => {
  it("AC-K12 K-05 JSONでないファイルは、ブラウザの英語の誤りではなく、日本語で選び直すファイルを示す", () => {
    const target = createMemoryStore();
    target.write("employees", [{ id: "e1" }]);

    expect(() => importBackup(target, "番号,氏名\nE001,試験 一郎")).toThrow(
      "kynt-ai で書き出したJSONではありません。データ管理の「JSONで書き出す」で作ったファイルを選んでください。",
    );
    expect(target.read("employees")).toEqual([{ id: "e1" }]);
  });
});

describe("形の崩れたファイル（QA-02）", () => {
  const brokenWith = (collections: Record<string, unknown>) => {
    const backup = exportBackup(
      createMemoryStore(),
      new Date("2026-12-14T00:00:00Z"),
    );
    return JSON.stringify({
      ...backup,
      collections: { ...backup.collections, ...collections },
    });
  };

  it.each([
    ["数だけの従業員", { employees: [{ id: "e1" }, 1] }, "従業員の2件目"],
    ["id の無い打刻", { punches: [{ kind: "clockIn" }] }, "打刻の1件目"],
    ["配列の申請", { requests: [["r1"]] }, "申請の1件目"],
    ["null の会社の設定", { settings: [null] }, "会社の設定の1件目"],
  ])(
    "AC-K24 %sがあるファイルは読み込まず、何件目かを日本語で示し、今のデータを残す",
    (_label, collections, where) => {
      const target = createMemoryStore();
      target.write("employees", [{ id: "now" }]);
      target.write("auditLogs", [{ id: "x" }]);

      expect(() => importBackup(target, brokenWith(collections))).toThrow(
        `JSONの${where}の形が崩れているため、読み込みませんでした。今のデータは変わっていません。`,
      );
      expect(target.read("employees")).toEqual([{ id: "now" }]);
      expect(target.read("auditLogs")).toEqual([{ id: "x" }]);
    },
  );

  it("AC-K05 今より新しい版のファイルは読み込まず、読める版を日本語で示す", () => {
    const backup = exportBackup(
      createMemoryStore(),
      new Date("2026-12-14T00:00:00Z"),
    );
    const target = createMemoryStore();
    target.write("employees", [{ id: "now" }]);

    expect(() =>
      importBackup(target, JSON.stringify({ ...backup, schemaVersion: 99 })),
    ).toThrow("版 99 の形は読めません。");
    expect(target.read("employees")).toEqual([{ id: "now" }]);
  });
});
