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
});
