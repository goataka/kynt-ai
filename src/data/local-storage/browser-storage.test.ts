import {
  appKeyPrefix,
  isOwnStorageKey,
  previewKeyPrefix,
  releaseKeyPrefix,
  scopedStorage,
} from "./browser-storage";
import { createLocalStorageStore, migrateStorage } from "./local-storage-store";
import { rescueDump } from "./rescue";

/** 呼ばれた操作とキーを残す保存先。中身は本物の localStorage に置く */
function recordingStorage() {
  const calls: { method: string; key?: string }[] = [];
  const storage: Storage = {
    get length() {
      return localStorage.length;
    },
    key: (index: number) => localStorage.key(index),
    getItem: (key: string) => {
      calls.push({ method: "getItem", key });
      return localStorage.getItem(key);
    },
    setItem: (key: string, value: string) => {
      calls.push({ method: "setItem", key });
      localStorage.setItem(key, value);
    },
    removeItem: (key: string) => {
      calls.push({ method: "removeItem", key });
      localStorage.removeItem(key);
    },
    clear: () => {
      calls.push({ method: "clear" });
      localStorage.clear();
    },
  };
  return { storage, calls };
}

/** 公開版の利用者のデータ（架空のもの） */
function seedReleaseData() {
  localStorage.setItem("kynt-ai:v3:employees", JSON.stringify([{ id: "E1" }]));
  localStorage.setItem("kynt-ai:v3:punches", JSON.stringify([{ id: "p1" }]));
  localStorage.setItem("kynt-ai:session", "E1");
  localStorage.setItem("other-app:setting", "x");
}

function snapshotOutside(prefix: string) {
  return Object.fromEntries(
    Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i))
      .filter((key): key is string => key !== null && !key.startsWith(prefix))
      .map((key) => [key, localStorage.getItem(key)]),
  );
}

beforeEach(() => localStorage.clear());

describe("版ごとに分けた保存先", () => {
  it("AC-K23 NF-13 公開版の接頭辞は今まで通りで、確認用の接頭辞は公開版の接頭辞で始まらない", () => {
    expect(releaseKeyPrefix).toBe("kynt-ai:");
    expect(previewKeyPrefix.startsWith(releaseKeyPrefix)).toBe(false);
    expect(releaseKeyPrefix.startsWith(previewKeyPrefix)).toBe(false);
    // テストは公開版として作る
    expect(appKeyPrefix).toBe(releaseKeyPrefix);
  });

  it("AC-K23 NF-13 キーに接頭辞を付けて読み書きし、数と並びは自分のキーだけにする", () => {
    seedReleaseData();
    const preview = scopedStorage(localStorage, previewKeyPrefix);
    preview.setItem("v3:punches", "[]");

    expect(localStorage.getItem("kynt-ai-preview:v3:punches")).toBe("[]");
    expect(preview.length).toBe(1);
    expect(preview.key(0)).toBe("v3:punches");
    expect(preview.key(1)).toBeNull();
    expect(preview.getItem("v3:employees")).toBeNull();
  });

  it("AC-K23 NF-13 すべて消すのは自分のキーだけで、公開版とほかのページのキーは残す", () => {
    seedReleaseData();
    const before = snapshotOutside(previewKeyPrefix);
    const preview = scopedStorage(localStorage, previewKeyPrefix);
    preview.setItem("v3:punches", "[]");
    preview.setItem("session", "E9");

    preview.clear();

    expect(preview.length).toBe(0);
    expect(snapshotOutside(previewKeyPrefix)).toEqual(before);
  });

  it("AC-K23 NF-13 確認用の版の保存、移行、書き出し、すべて消すは、確認用の接頭辞の外のキーを読まず、書かず、消さない", () => {
    seedReleaseData();
    // 前の版の形の公開版のデータもあると、移行が公開版のデータを拾わないかも確かめられる
    localStorage.setItem(
      "kynt-ai:v1:employees",
      JSON.stringify([{ id: "old" }]),
    );
    const before = snapshotOutside(previewKeyPrefix);
    const { storage, calls } = recordingStorage();
    const preview = scopedStorage(storage, previewKeyPrefix);

    expect(migrateStorage(preview)).toBeUndefined();
    const store = createLocalStorageStore(preview);
    store.write("employees", [{ id: "P1" }]);
    expect(store.read("employees")).toEqual([{ id: "P1" }]);
    expect(store.read("punches")).toEqual([]);
    store.transaction(() => store.write("punches", [{ id: "pp" }]));
    rescueDump(preview, new Date("2026-12-14T00:00:00Z"));
    preview.clear();

    expect(calls.length).toBeGreaterThan(0);
    expect(calls.filter(({ method }) => method === "clear")).toEqual([]);
    expect(
      calls.filter(({ key }) => !key?.startsWith(previewKeyPrefix)),
    ).toEqual([]);
    expect(snapshotOutside(previewKeyPrefix)).toEqual(before);
  });

  it("AC-K23 NF-13 公開版の保存先も、確認用のキーを読まず、書かず、消さない", () => {
    localStorage.setItem("kynt-ai-preview:v3:employees", "[{}]");
    localStorage.setItem("kynt-ai-preview:v1:employees", "[{}]");
    const { storage, calls } = recordingStorage();
    const release = scopedStorage(storage, releaseKeyPrefix);

    expect(migrateStorage(release)).toBeUndefined();
    createLocalStorageStore(release).write("employees", []);
    release.clear();

    expect(
      calls.filter(({ key }) => !key?.startsWith(releaseKeyPrefix)),
    ).toEqual([]);
    expect(localStorage.getItem("kynt-ai-preview:v3:employees")).toBe("[{}]");
    expect(localStorage.getItem("kynt-ai-preview:v1:employees")).toBe("[{}]");
  });

  it("AC-K21 AC-K23 NF-13 ほかのタブの変更は、自分の接頭辞のキーと、すべて消した時だけを合図にする", () => {
    expect(isOwnStorageKey("kynt-ai:v3:punches", releaseKeyPrefix)).toBe(true);
    expect(
      isOwnStorageKey("kynt-ai-preview:v3:punches", releaseKeyPrefix),
    ).toBe(false);
    expect(
      isOwnStorageKey("kynt-ai-preview:v3:punches", previewKeyPrefix),
    ).toBe(true);
    expect(isOwnStorageKey("kynt-ai:v3:punches", previewKeyPrefix)).toBe(false);
    expect(isOwnStorageKey(null, previewKeyPrefix)).toBe(true);
  });
});
