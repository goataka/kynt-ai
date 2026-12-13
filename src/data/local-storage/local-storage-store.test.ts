import { createCollectionRepositories } from "../collection-repositories";
import { describeRepositoriesContract } from "../contract/repositories-contract";
import {
  createLocalStorageStore,
  StorageFullError,
  storageKey,
} from "./local-storage-store";

beforeEach(() => localStorage.clear());

describeRepositoriesContract("LocalStorage", () =>
  createCollectionRepositories(createLocalStorageStore(localStorage)),
);

describe("LocalStorage の保存先", () => {
  it("製品の接頭辞と保存の形の版をキーに付ける", () => {
    expect(storageKey("punches")).toBe("kynt-ai:v2:punches");
  });

  it("AC-K03 容量を超えた時は StorageFullError にする", () => {
    const fullStorage = {
      ...localStorage,
      getItem: () => null,
      setItem: () => {
        throw new DOMException("full", "QuotaExceededError");
      },
    } as Storage;
    const store = createLocalStorageStore(fullStorage);

    expect(() => store.write("punches", [])).toThrow(StorageFullError);
  });
});
