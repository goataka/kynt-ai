import { importBackup } from "../backup";
import { createMemoryStore } from "../memory/memory-store";
import { storageKey } from "./local-storage-store";
import { rescueDump } from "./rescue";

const at = new Date("2026-12-14T03:00:00Z");

describe("画面を出せない時の書き出し", () => {
  beforeEach(() => localStorage.clear());

  it("AC-K20 保存したデータを、JSONで書き出すのと同じ形で書き出し、そのまま読み込める", () => {
    localStorage.setItem(
      storageKey("employees"),
      JSON.stringify([{ id: "e1" }]),
    );
    localStorage.setItem(storageKey("punches"), JSON.stringify([{ id: "p1" }]));
    const dump = rescueDump(localStorage, at);
    const target = createMemoryStore();

    importBackup(target, JSON.stringify(dump));

    expect(dump.exportedAt).toBe("2026-12-14T03:00:00.000Z");
    expect(dump.unreadable).toBeUndefined();
    expect(target.read("employees")).toEqual([{ id: "e1" }]);
    expect(target.read("punches")).toEqual([{ id: "p1" }]);
  });

  it("AC-K20 JSONとして読めないデータも、元の文字のまま残す", () => {
    localStorage.setItem(storageKey("employees"), "{壊れた");
    localStorage.setItem(storageKey("punches"), JSON.stringify([{ id: "p1" }]));

    const dump = rescueDump(localStorage, at);

    expect(dump.unreadable).toEqual({ employees: "{壊れた" });
    expect(dump.collections.punches).toEqual([{ id: "p1" }]);
    expect(dump.collections).not.toHaveProperty("employees");
  });
});
