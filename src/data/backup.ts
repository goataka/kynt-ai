import { CollectionName, type CollectionStore } from "./collection-store";
import { schemaVersion } from "./local-storage/local-storage-store";

const backupFormat = "kynt-ai-backup";

type Collections = Readonly<Record<CollectionName, readonly unknown[]>>;

export type Backup = Readonly<{
  format: typeof backupFormat;
  schemaVersion: number;
  exportedAt: string;
  collections: Collections;
}>;

const collectionNames = Object.values(CollectionName);
/** 後から足した集まり。前に書き出したJSONに無くても読み込み、空として扱う */
const optionalCollections: ReadonlySet<CollectionName> = new Set([
  CollectionName.monthlyRecords,
  CollectionName.monthlyCloses,
]);

export function exportBackup(store: CollectionStore, exportedAt: Date): Backup {
  const collections = Object.fromEntries(
    collectionNames.map((name) => [name, store.read(name)]),
  ) as Collections;
  return {
    format: backupFormat,
    schemaVersion,
    exportedAt: exportedAt.toISOString(),
    collections,
  };
}

function isBackup(value: unknown): value is Backup {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<Backup>;
  const collections = candidate.collections as Partial<Collections> | undefined;
  return (
    candidate.format === backupFormat &&
    candidate.schemaVersion === schemaVersion &&
    collections !== undefined &&
    collectionNames.every(
      (name) =>
        Array.isArray(collections[name]) ||
        (optionalCollections.has(name) && collections[name] === undefined),
    )
  );
}

/** 書き出したJSONを読み込み、今のデータを置き換える */
export function importBackup(store: CollectionStore, json: string) {
  const parsed: unknown = JSON.parse(json);
  if (!isBackup(parsed)) {
    throw new Error("kynt-ai で書き出した、同じ版のJSONではありません。");
  }
  collectionNames.forEach((name) =>
    store.write(name, parsed.collections[name] ?? []),
  );
}
