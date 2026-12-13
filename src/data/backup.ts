import { CollectionName, type CollectionStore } from "./collection-store";
import {
  isComplete,
  migrate,
  schemaVersion,
  type Collections,
} from "./migrations";

const backupFormat = "kynt-ai-backup";

export type Backup = Readonly<{
  format: typeof backupFormat;
  schemaVersion: number;
  exportedAt: string;
  collections: Collections;
}>;

const collectionNames = Object.values(CollectionName);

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

type StoredBackup = Readonly<{
  format: typeof backupFormat;
  schemaVersion: number;
  collections: Readonly<Partial<Record<string, readonly unknown[]>>>;
}>;

function isStoredBackup(value: unknown): value is StoredBackup {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<StoredBackup>;
  return (
    candidate.format === backupFormat &&
    typeof candidate.schemaVersion === "number" &&
    typeof candidate.collections === "object" &&
    candidate.collections !== null
  );
}

/**
 * 書き出したJSONを読み込み、今のデータを置き換える
 * 前の版のJSONは、今の版の形に移行してから読み込む（AC-K05）
 */
export function importBackup(store: CollectionStore, json: string) {
  const parsed: unknown = JSON.parse(json);
  if (!isStoredBackup(parsed)) {
    throw new Error("kynt-ai で書き出したJSONではありません。");
  }
  const collections = migrate(parsed.collections, parsed.schemaVersion);
  if (!isComplete(collections)) {
    throw new Error("JSONに足りないデータがあります。");
  }
  collectionNames.forEach((name) => store.write(name, collections[name]));
}
