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

const idOf = (log: unknown) =>
  typeof log === "object" && log !== null
    ? (log as Readonly<{ id?: unknown }>).id
    : undefined;

/**
 * 今の監査ログの後ろに、読み込んだ監査ログのうち今の監査ログに無いものだけを足す
 * 同じ id のものと、id の無いものは足さない
 * 監査ログは追記のみで、読み込みでも消したり置き換えたりしない。要件 I-02、AC-I03
 */
function mergeAuditLogs(
  current: readonly unknown[],
  imported: readonly unknown[],
) {
  const known = new Set(current.map(idOf));
  const added = imported.filter((log) => {
    const id = idOf(log);
    if (typeof id !== "string" || known.has(id)) return false;
    known.add(id);
    return true;
  });
  return { merged: [...current, ...added], addedCount: added.length };
}

export type ImportResult = Readonly<{
  /** 読み込んだJSONを書き出した日時。JSONに無い時は空 */
  exportedAt: string;
  /** 読み込んだJSONから足した監査ログの件数 */
  addedAuditLogs: number;
}>;

const notBackupMessage =
  "kynt-ai で書き出したJSONではありません。データ管理の「JSONで書き出す」で作ったファイルを選んでください。";

/** JSONとして読めない時も、ブラウザの英語の誤りではなく、日本語で理由を出す。要件 K-05 */
function parseJson(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    throw new Error(notBackupMessage);
  }
}

/**
 * 書き出したJSONを読み込み、今のデータを置き換える
 * 監査ログだけは置き換えず、今の監査ログを残したまま、無いものを後ろに足す（AC-I03）
 * 前の版のJSONは、今の版の形に移行してから読み込む（AC-K05）
 */
export function importBackup(
  store: CollectionStore,
  json: string,
): ImportResult {
  const parsed = parseJson(json);
  if (!isStoredBackup(parsed)) {
    throw new Error(notBackupMessage);
  }
  const collections = migrate(parsed.collections, parsed.schemaVersion);
  if (!isComplete(collections)) {
    throw new Error("JSONに足りないデータがあります。");
  }
  const { merged, addedCount } = mergeAuditLogs(
    store.read(CollectionName.auditLogs),
    collections.auditLogs,
  );
  collectionNames.forEach((name) =>
    store.write(
      name,
      name === CollectionName.auditLogs ? merged : collections[name],
    ),
  );
  const exportedAt = (parsed as Readonly<{ exportedAt?: unknown }>).exportedAt;
  return {
    exportedAt: typeof exportedAt === "string" ? exportedAt : "",
    addedAuditLogs: addedCount,
  };
}
