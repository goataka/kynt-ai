import { CollectionName, type CollectionStore } from "../collection-store";
import { migrate, schemaVersion } from "../migrations";

const prefixOf = (version: number) => `kynt-ai:v${version}:`;
const keyPrefix = prefixOf(schemaVersion);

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

/** 保存されている、いちばん新しい前の版。無ければ undefined */
function olderVersionIn(storage: Storage) {
  const versions = Array.from({ length: storage.length }, (_, i) =>
    storage.key(i),
  )
    .map((key) => /^kynt-ai:v(\d+):/.exec(key ?? "")?.[1])
    .filter((v) => v !== undefined)
    .map(Number)
    .filter((v) => v < schemaVersion);
  return versions.length === 0 ? undefined : Math.max(...versions);
}

/**
 * 前の版で保存したデータを、今の版の形に移して書き直す。要件 K-08、受け入れ基準 AC-K05
 * 今の版のデータが既にあれば何もしない。移したら前の版のキーを消す
 * 移した時は、その元の版を返す
 */
export function migrateStorage(storage: Storage): number | undefined {
  const names = Object.values(CollectionName);
  const hasCurrent = names.some((name) => storage.getItem(storageKey(name)));
  const older = olderVersionIn(storage);
  if (hasCurrent || older === undefined) return undefined;
  const collections = Object.fromEntries(
    names.flatMap((name) => {
      const json = storage.getItem(`${prefixOf(older)}${name}`);
      return json === null ? [] : [[name, JSON.parse(json) as unknown[]]];
    }),
  );
  const migrated = migrate(collections, older);
  const store = createLocalStorageStore(storage);
  names.forEach((name) => store.write(name, migrated[name] ?? []));
  names.forEach((name) => storage.removeItem(`${prefixOf(older)}${name}`));
  return older;
}
