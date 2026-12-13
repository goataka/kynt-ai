import { exportBackup, importBackup } from "./backup";
import { createMemoryStore } from "./memory/memory-store";

describe("バックアップ", () => {
  it("書き出したJSONを別の保存先に読み込むと同じデータになる", () => {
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

  it("移行した月の合計が無い前の版のJSONも、空として読み込む", () => {
    const source = createMemoryStore();
    source.write("employees", [{ id: "e1" }]);
    source.write("monthlyRecords", [{ id: "old" }]);
    const backup = exportBackup(source, new Date("2026-12-14T00:00:00Z"));
    const { monthlyRecords: _, ...older } = backup.collections;
    const target = createMemoryStore();

    importBackup(target, JSON.stringify({ ...backup, collections: older }));

    expect(target.read("employees")).toEqual([{ id: "e1" }]);
    expect(target.read("monthlyRecords")).toEqual([]);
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
