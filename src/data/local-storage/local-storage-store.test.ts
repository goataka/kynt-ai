import { createCollectionRepositories } from "../collection-repositories";
import { RecordedFailure } from "../collection-store";
import { describeRepositoriesContract } from "../contract/repositories-contract";
import { createMemoryStore } from "../memory/memory-store";
import { recordPunch } from "../../usecases/punch";
import type { Dependencies } from "../../usecases/dependencies";
import {
  createLocalStorageStore,
  StorageFullError,
  storageKey,
  toStoredJson,
} from "./local-storage-store";
import { releaseKeyPrefix, scopedStorage } from "./browser-storage";

beforeEach(() => localStorage.clear());

describeRepositoriesContract("LocalStorage", () =>
  createCollectionRepositories(createLocalStorageStore(localStorage)),
);

/** 決めたキーに書くと、容量を超えたことにする保存先。ほかは本物の localStorage に書く */
function storageFullAt(fullKey: string): Storage {
  return {
    get length() {
      return localStorage.length;
    },
    key: (index: number) => localStorage.key(index),
    getItem: (key: string) => localStorage.getItem(key),
    removeItem: (key: string) => localStorage.removeItem(key),
    clear: () => localStorage.clear(),
    setItem: (key: string, value: string) => {
      if (key === fullKey) {
        throw new DOMException("full", "QuotaExceededError");
      }
      localStorage.setItem(key, value);
    },
  };
}

describe("LocalStorage の保存先", () => {
  it("保存の形の版をキーに付ける。製品の接頭辞は版ごとの保存先が付ける", () => {
    expect(storageKey("punches")).toBe("v3:punches");
    createLocalStorageStore(
      scopedStorage(localStorage, releaseKeyPrefix),
    ).write("punches", []);
    // 公開版のキーは今まで通り。公開済みのデータをそのまま読む
    expect(localStorage.getItem("kynt-ai:v3:punches")).toBe("[]");
  });

  it("AC-K03 容量を超えた時は StorageFullError にし、保存できなかったことと書き出しを知らせる", () => {
    const store = createLocalStorageStore(storageFullAt(storageKey("punches")));

    expect(() => store.write("punches", [])).toThrow(StorageFullError);
    expect(() => store.write("punches", [])).toThrow(
      /保存できませんでした。.*書き出し/,
    );
  });

  it("AC-K03 Firefox の容量超過の知らせも StorageFullError にする", () => {
    const firefox = {
      ...storageFullAt(""),
      setItem: () => {
        throw new DOMException("full", "NS_ERROR_DOM_QUOTA_REACHED");
      },
    } as Storage;

    expect(() => createLocalStorageStore(firefox).write("punches", [])).toThrow(
      StorageFullError,
    );
  });
});

describe("保存する文字（K-09、AC-K23）", () => {
  const items = [
    { id: "1", name: "山田 太郎", reason: "私用のため 🙂", note: "café" },
  ];

  it("AC-K23 日本語などの ASCII の外の文字は \\uXXXX で書き、保存する文字を ASCII に収める", () => {
    createLocalStorageStore(localStorage).write("employees", items);

    const stored = localStorage.getItem(storageKey("employees")) ?? "";
    expect(stored).toMatch(/^[\u0000-\u007f]*$/);
    expect(stored).toContain("\\u5c71\\u7530");
    expect(stored).toContain("caf\\u00e9");
  });

  it("AC-K23 書いた値は、元の文字のまま読める（絵文字を含む）", () => {
    createLocalStorageStore(localStorage).write("employees", items);

    expect(createLocalStorageStore(localStorage).read("employees")).toEqual(
      items,
    );
    expect(JSON.parse(toStoredJson(items))).toEqual(items);
  });

  it("AC-K23 前の版の書き方（日本語をそのまま書いた値）も読める", () => {
    localStorage.setItem(storageKey("employees"), JSON.stringify(items));

    expect(createLocalStorageStore(localStorage).read("employees")).toEqual(
      items,
    );
  });
});

describe("書き込みのまとめ（K-09、I-01）", () => {
  it("L-21 AC-K03 I-01 打刻の後の監査ログで容量を超えたら、打刻も残さない", () => {
    const store = createLocalStorageStore(
      storageFullAt(storageKey("auditLogs")),
    );
    const dependencies: Dependencies = {
      repositories: createCollectionRepositories(store),
      now: () => new Date("2026-12-14T00:00:00Z"),
      createId: () => "id-1",
    };

    expect(() =>
      store.transaction(() =>
        recordPunch(dependencies, {
          employeeId: "E004",
          kind: "clockIn",
          location: "office",
        }),
      ),
    ).toThrow(StorageFullError);

    // 書く前に無かったキーは、空の配列でなく、無いまま戻す
    expect(localStorage.getItem(storageKey("punches"))).toBeNull();
    expect(dependencies.repositories.punches.listByEmployee("E004")).toEqual(
      [],
    );
  });

  it("L-21 AC-K03 書く前にあった値は、その値に書き戻す", () => {
    const store = createLocalStorageStore(
      storageFullAt(storageKey("auditLogs")),
    );
    store.write("employees", [{ id: "E001" }]);

    expect(() =>
      store.transaction(() => {
        store.write("employees", [{ id: "E001" }, { id: "E002" }]);
        store.write("employees", [{ id: "E001" }, { id: "E003" }]);
        store.write("auditLogs", [{ id: "log" }]);
      }),
    ).toThrow(StorageFullError);

    expect(store.read("employees")).toEqual([{ id: "E001" }]);
  });

  it("時間のかかる処理でも、失敗したら書く前に戻す", async () => {
    const store = createLocalStorageStore(localStorage);

    await expect(
      store.transaction(async () => {
        store.write("credentials", [{ id: "E001" }]);
        await Promise.resolve();
        throw new Error("失敗");
      }),
    ).rejects.toThrow("失敗");

    expect(localStorage.getItem(storageKey("credentials"))).toBeNull();
  });

  it("成功したまとめは残す。後のまとめの失敗では戻さない", () => {
    const store = createLocalStorageStore(localStorage);
    store.transaction(() => store.write("punches", [{ id: "p1" }]));

    expect(() =>
      store.transaction(() => {
        store.write("punches", [{ id: "p1" }, { id: "p2" }]);
        throw new Error("失敗");
      }),
    ).toThrow("失敗");

    expect(store.read("punches")).toEqual([{ id: "p1" }]);
  });

  it("AC-J04 失敗した試みを残す失敗（ログインの失敗）では、書いたものを戻さない", () => {
    [createLocalStorageStore(localStorage), createMemoryStore()].forEach(
      (store) => {
        expect(() =>
          store.transaction(() => {
            store.write("auditLogs", [{ id: "loginFailed" }]);
            throw new RecordedFailure("番号かパスワードが違います。");
          }),
        ).toThrow(RecordedFailure);

        expect(store.read("auditLogs")).toEqual([{ id: "loginFailed" }]);
      },
    );
  });

  it("メモリの保存先も、失敗したら書く前に戻す", () => {
    const store = createMemoryStore();
    store.write("punches", [{ id: "p1" }]);

    expect(() =>
      store.transaction(() => {
        store.write("punches", []);
        store.write("requests", [{ id: "r1" }]);
        throw new Error("失敗");
      }),
    ).toThrow("失敗");

    expect(store.read("punches")).toEqual([{ id: "p1" }]);
    expect(store.read("requests")).toEqual([]);
  });
});

describe("読んだ値の使い回し（データの量。docs/references/data-volume.md）", () => {
  it("保存が変わらない間は、同じ配列を返して読み直さない", () => {
    const store = createLocalStorageStore(localStorage);
    store.write("employees", [{ id: "E001" }]);
    expect(store.read("employees")).toBe(store.read("employees"));
  });

  it("ほかのタブが書き換えた時は、新しい値を読む", () => {
    const store = createLocalStorageStore(localStorage);
    store.write("employees", [{ id: "E001" }]);
    store.read("employees");
    localStorage.setItem(storageKey("employees"), '[{"id":"E002"}]');
    expect(store.read("employees")).toEqual([{ id: "E002" }]);
  });

  it("AC-K03 容量を超えて書く前に戻した時は、戻した値を読む", () => {
    const store = createLocalStorageStore(
      storageFullAt(storageKey("auditLogs")),
    );
    const repositories = createCollectionRepositories(store);
    repositories.punches.append({
      id: "P1",
      employeeId: "E001",
      kind: "clockIn",
      location: "office",
      punchedAt: "2026-12-01T00:00:00.000Z",
    });
    expect(repositories.punches.listByEmployee("E001")).toHaveLength(1);
    expect(() =>
      store.transaction(() => {
        repositories.punches.append({
          id: "P2",
          employeeId: "E001",
          kind: "clockOut",
          location: "office",
          punchedAt: "2026-12-01T09:00:00.000Z",
        });
        expect(repositories.punches.listByEmployee("E001")).toHaveLength(2);
        store.write("auditLogs", [{ id: "A1" }]);
      }),
    ).toThrow(StorageFullError);
    expect(
      repositories.punches.listByEmployee("E001").map(({ id }) => id),
    ).toEqual(["P1"]);
  });
});
