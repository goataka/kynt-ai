import {
  createLocalStorageStore,
  migrateStorage,
  StorageFullError,
  storageKey,
} from "./local-storage-store";

beforeEach(() => localStorage.clear());

describe("前の版の保存データの移行", () => {
  it("AC-K05 版1のデータを今の版の形に移し、前の版のキーを消す", () => {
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
    expect(store.read("shiftAssignments")).toEqual([]);
    expect(localStorage.getItem("kynt-ai:v1:employees")).toBeNull();
  });

  it("AC-K05 版2のデータを今の版の形に移す", () => {
    localStorage.setItem(
      "kynt-ai:v2:monthlyCloses",
      JSON.stringify([{ id: "c1" }]),
    );

    expect(migrateStorage(localStorage)).toBe(2);

    const store = createLocalStorageStore(localStorage);
    expect(store.read("monthlyCloses")).toEqual([{ id: "c1" }]);
    expect(store.read("shiftAssignments")).toEqual([]);
    expect(localStorage.getItem("kynt-ai:v2:monthlyCloses")).toBeNull();
  });

  it("AC-K05 版3のデータを今の版の形に移す", () => {
    localStorage.setItem(
      "kynt-ai:v3:shiftAssignments",
      JSON.stringify([{ id: "s1" }]),
    );

    expect(migrateStorage(localStorage)).toBe(3);

    const store = createLocalStorageStore(localStorage);
    expect(store.read("shiftAssignments")).toEqual([{ id: "s1" }]);
    expect(store.read("healthInterviewRequests")).toEqual([]);
    expect(localStorage.getItem("kynt-ai:v3:shiftAssignments")).toBeNull();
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

  it("L-21 AC-K05 AC-K03 移す途中で容量を超えたら、一部だけ移した状態にせず、前の版のデータを残す", () => {
    localStorage.setItem(
      "kynt-ai:v1:employees",
      JSON.stringify([{ id: "e1" }]),
    );
    localStorage.setItem("kynt-ai:v1:punches", JSON.stringify([{ id: "p1" }]));
    const full = {
      get length() {
        return localStorage.length;
      },
      key: (index: number) => localStorage.key(index),
      getItem: (key: string) => localStorage.getItem(key),
      removeItem: (key: string) => localStorage.removeItem(key),
      clear: () => localStorage.clear(),
      setItem: (key: string, value: string) => {
        if (key === storageKey("punches")) {
          throw new DOMException("full", "QuotaExceededError");
        }
        localStorage.setItem(key, value);
      },
    } as Storage;

    expect(() => migrateStorage(full)).toThrow(StorageFullError);

    expect(localStorage.getItem(storageKey("employees"))).toBeNull();
    expect(localStorage.getItem("kynt-ai:v1:employees")).not.toBeNull();
    expect(localStorage.getItem("kynt-ai:v1:punches")).not.toBeNull();
  });

  it("保存データが無ければ何もしない", () => {
    expect(migrateStorage(localStorage)).toBeUndefined();
    expect(localStorage.length).toBe(0);
  });
});
