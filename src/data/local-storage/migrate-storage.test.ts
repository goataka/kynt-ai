import {
  createLocalStorageStore,
  migrateStorage,
  StorageFullError,
  storageKey,
} from "./local-storage-store";
import { releaseKeyPrefix, scopedStorage } from "./browser-storage";

beforeEach(() => localStorage.clear());

/** 公開版の接頭辞のキーだけを扱う保存先。画面と同じく、これを通して移す */
const app = () => scopedStorage(localStorage, releaseKeyPrefix);

describe("前の版の保存データの移行", () => {
  it("AC-K05 版1のデータを今の版の形に移し、前の版のキーを消す", () => {
    localStorage.setItem(
      "kynt-ai:v1:employees",
      JSON.stringify([{ id: "e1" }]),
    );
    localStorage.setItem("kynt-ai:v1:punches", JSON.stringify([{ id: "p1" }]));

    expect(migrateStorage(app())).toBe(1);

    const store = createLocalStorageStore(app());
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

    expect(migrateStorage(app())).toBe(2);

    const store = createLocalStorageStore(app());
    expect(store.read("monthlyCloses")).toEqual([{ id: "c1" }]);
    expect(store.read("shiftAssignments")).toEqual([]);
    expect(localStorage.getItem("kynt-ai:v2:monthlyCloses")).toBeNull();
  });

  it("今の版のデータがあれば何もしない", () => {
    localStorage.setItem(
      "kynt-ai:v1:employees",
      JSON.stringify([{ id: "old" }]),
    );
    createLocalStorageStore(app()).write("employees", [{ id: "new" }]);

    expect(migrateStorage(app())).toBeUndefined();
    expect(createLocalStorageStore(app()).read("employees")).toEqual([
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
        if (key === `${releaseKeyPrefix}${storageKey("punches")}`) {
          throw new DOMException("full", "QuotaExceededError");
        }
        localStorage.setItem(key, value);
      },
    } as Storage;

    expect(() => migrateStorage(scopedStorage(full, releaseKeyPrefix))).toThrow(
      StorageFullError,
    );

    expect(app().getItem(storageKey("employees"))).toBeNull();
    expect(localStorage.getItem("kynt-ai:v1:employees")).not.toBeNull();
    expect(localStorage.getItem("kynt-ai:v1:punches")).not.toBeNull();
  });

  it("保存データが無ければ何もしない", () => {
    expect(migrateStorage(app())).toBeUndefined();
    expect(localStorage.length).toBe(0);
  });
});
