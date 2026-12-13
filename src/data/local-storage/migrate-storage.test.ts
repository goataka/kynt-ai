import { createLocalStorageStore, migrateStorage } from "./local-storage-store";

beforeEach(() => localStorage.clear());

describe("前の版の保存データの移行", () => {
  it("AC-K05 版1のデータを版2の形に移し、前の版のキーを消す", () => {
    localStorage.setItem(
      "kynt-ai:v1:employees",
      JSON.stringify([{ id: "e1" }]),
    );
    localStorage.setItem("kynt-ai:v1:punches", JSON.stringify([{ id: "p1" }]));

    expect(migrateStorage(localStorage)).toBe(1);

    const store = createLocalStorageStore(localStorage);
    expect(store.read("employees")).toEqual([{ id: "e1" }]);
    expect(store.read("punches")).toEqual([{ id: "p1" }]);
    expect(store.read("monthlyCloses")).toEqual([]);
    expect(localStorage.getItem("kynt-ai:v1:employees")).toBeNull();
  });

  it("今の版のデータがあれば何もしない", () => {
    localStorage.setItem(
      "kynt-ai:v1:employees",
      JSON.stringify([{ id: "old" }]),
    );
    createLocalStorageStore(localStorage).write("employees", [{ id: "new" }]);

    expect(migrateStorage(localStorage)).toBeUndefined();
    expect(createLocalStorageStore(localStorage).read("employees")).toEqual([
      { id: "new" },
    ]);
  });

  it("保存データが無ければ何もしない", () => {
    expect(migrateStorage(localStorage)).toBeUndefined();
    expect(localStorage.length).toBe(0);
  });
});
