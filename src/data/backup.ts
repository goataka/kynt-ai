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

const isObject = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * 1件の形が、画面で読める最低限の形か。どれも項目の集まり（オブジェクト）で、文字の id を持つ
 * 監査ログは、id の無いものを足さずに読み込む（AC-I03）ので、ここでは見ない
 */
function isReadableItem(name: CollectionName, item: unknown) {
  if (name === CollectionName.auditLogs) return true;
  return isObject(item) && typeof item.id === "string";
}

/**
 * 形の崩れた項目があれば、何件目かを日本語で返す。読み込むと画面を出せなくなるため、書く前に断る。AC-K24
 * 壊れたファイルや手で直したファイルを読み込んだ時に、今のデータを残すため
 */
function brokenItemIn(collections: Collections) {
  for (const name of collectionNames) {
    const index = collections[name].findIndex(
      (item) => !isReadableItem(name, item),
    );
    if (index >= 0) return `${collectionLabels[name]}の${index + 1}件目`;
  }
  return undefined;
}

export const collectionLabels: Readonly<Record<CollectionName, string>> = {
  employees: "従業員",
  punches: "打刻",
  auditLogs: "監査ログ",
  requests: "申請",
  workStyles: "勤務形態",
  settings: "会社の設定",
  credentials: "パスワード",
  monthlyRecords: "月の合計",
  monthlyCloses: "月の締め",
  shiftAssignments: "シフト",
  healthInterviewRequests: "医師の面接指導の申出",
  pcLogs: "パソコンの使用時間の記録",
  healthMeasures: "健康・福祉確保措置の記録",
  onCallDuties: "オンコールの待機の日",
  absenceDecisions: "欠勤と決めた日",
};

/**
 * 書き出したJSONを読み込み、今のデータを置き換える
 * 監査ログだけは置き換えず、今の監査ログを残したまま、無いものを後ろに足す（AC-I03）
 * 前の版のJSONは、今の版の形に移行してから読み込む（AC-K05）
 * guard は、形を確かめた後、書き込む前に呼ぶ。読み込んではいけない時は投げる。投げた時、今のデータは変わらない
 */
export function importBackup(
  store: CollectionStore,
  json: string,
  guard: (incoming: Collections) => void = () => {},
): ImportResult {
  const parsed = parseJson(json);
  if (!isStoredBackup(parsed)) {
    throw new Error(notBackupMessage);
  }
  const collections = migrate(parsed.collections, parsed.schemaVersion);
  if (!isComplete(collections)) {
    throw new Error("JSONに足りないデータがあります。");
  }
  const broken = brokenItemIn(collections);
  if (broken !== undefined) {
    throw new Error(
      `JSONの${broken}の形が崩れているため、読み込みませんでした。今のデータは変わっていません。データ管理の「JSONで書き出す」で作ったファイルを、手で直さずに選んでください。`,
    );
  }
  guard(collections);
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
