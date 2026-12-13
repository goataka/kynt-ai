import type { CollectionName, CollectionStore } from "../collection-store";

/** 保存の形の版。形を変えた時は版を上げ、移行の処理を足す */
export const schemaVersion = 1;

const keyPrefix = `kynt-ai:v${schemaVersion}:`;

export class StorageFullError extends Error {
  constructor() {
    super(
      "ブラウザの保存容量が足りません。JSONで書き出してから古いデータを消してください。",
    );
    this.name = "StorageFullError";
  }
}

function isQuotaExceeded(error: unknown) {
  return error instanceof DOMException && error.name === "QuotaExceededError";
}

export function storageKey(name: CollectionName) {
  return `${keyPrefix}${name}`;
}

export function createLocalStorageStore(storage: Storage): CollectionStore {
  return {
    read: <T>(name: CollectionName) => {
      const json = storage.getItem(storageKey(name));
      return json === null ? [] : (JSON.parse(json) as readonly T[]);
    },
    write: (name, items) => {
      try {
        storage.setItem(storageKey(name), JSON.stringify(items));
      } catch (error) {
        if (isQuotaExceeded(error)) throw new StorageFullError();
        throw error;
      }
    },
  };
}
