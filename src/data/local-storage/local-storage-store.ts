import {
  CollectionName,
  StorageFullError,
  type CollectionStore,
} from "../collection-store";
import { migrate, schemaVersion } from "../migrations";
import { createUndoLog } from "../undo-log";

// キーは版ごとの接頭辞を除いた名前。接頭辞（公開版は kynt-ai:、確認用は kynt-ai-preview:）は browser-storage.ts の scopedStorage が付ける
// 公開版のキーは今まで通り kynt-ai:v3:punches の形になる
const prefixOf = (version: number) => `v${version}:`;
const keyPrefix = prefixOf(schemaVersion);

/** 容量を超えた時の知らせ。保存先によらない形を、ここからも使えるようにする */
export { StorageFullError };

/** ブラウザによって名前と番号が違う。22 と QuotaExceededError は多くのブラウザ、1014 と NS_ERROR_DOM_QUOTA_REACHED は Firefox */
function isQuotaExceeded(error: unknown) {
  return (
    error instanceof DOMException &&
    (error.name === "QuotaExceededError" ||
      error.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
      error.code === 22 ||
      error.code === 1014)
  );
}

export function storageKey(name: CollectionName) {
  return `${keyPrefix}${name}`;
}

const hexDigits = "0123456789abcdef";

/**
 * LocalStorage に置く文字。JSON のうち ASCII の外の文字（日本語など）を \uXXXX で書き、ASCII だけにする。AC-K23
 * Safari は、1文字を1バイトで持てない文字列を、すべての文字で2バイトとして数える。
 * 日本語の名前や理由を含む監査ログなどが倍の容量を取り、上限の想定（30人で3か月）が入らなかった
 * 文字を置き換えただけの文字列は、中身が ASCII でも2バイトのまま持つことがあるため、バイトの列から TextDecoder で作り直す
 * Chrome と Firefox は1割ほど増えるだけで済む
 * JSON.parse は \uXXXX を元の文字に戻すので、読む側と、前に書いたデータの読み方は変わらない。docs/references/data-volume.md
 */
export function toStoredJson(items: unknown): string {
  const json = JSON.stringify(items);
  let length = json.length;
  for (let i = 0; i < json.length; i += 1) {
    if (json.charCodeAt(i) > 0x7f) length += 5;
  }
  const bytes = new Uint8Array(length);
  let at = 0;
  for (let i = 0; i < json.length; i += 1) {
    const code = json.charCodeAt(i);
    if (code <= 0x7f) {
      bytes[at++] = code;
      continue;
    }
    // \uXXXX。JSON の文字列の中でしか ASCII の外の文字は出ないので、JSON として正しいまま
    bytes[at++] = 0x5c;
    bytes[at++] = 0x75;
    for (const shift of [12, 8, 4, 0]) {
      bytes[at++] = hexDigits.charCodeAt((code >> shift) & 0xf);
    }
  }
  return new TextDecoder().decode(bytes);
}

/**
 * LocalStorage に置く。storage には、この版の接頭辞のキーだけを扱う保存先（browser-storage.ts の appLocalStorage）を渡す
 * 1つの操作で書く複数のキーは transaction でまとめ、途中で失敗したら書く前に戻す
 * 書く前の値は文字のまま覚え、無かったキーは消して戻す
 */
export function createLocalStorageStore(storage: Storage): CollectionStore {
  const undoLog = createUndoLog<string, string | null>(
    (key) => storage.getItem(key),
    (key, json) => {
      if (json === null) storage.removeItem(key);
      else storage.setItem(key, json);
    },
  );
  // 読んだ文字と、それを JSON として読んだ値。文字が同じ間は読み直さない
  // 画面は1回の表示で同じ集まりを人数分読むため、人数が多いと読み直しが遅さの大半になる。docs/references/data-volume.md
  // 文字で確かめるので、ほかのタブが書いた時も、書く前に戻した時も、新しい値を読む。返す配列は変えずに使う（メモリの保存先と同じ）
  const parsed = new Map<string, Readonly<{ json: string; items: unknown }>>();
  return {
    read: <T>(name: CollectionName) => {
      const key = storageKey(name);
      const json = storage.getItem(key);
      if (json === null) return [];
      const cached = parsed.get(key);
      if (cached?.json === json) return cached.items as readonly T[];
      const items = JSON.parse(json) as readonly T[];
      parsed.set(key, { json, items });
      return items;
    },
    write: (name, items) => {
      const key = storageKey(name);
      undoLog.beforeWrite(key);
      try {
        storage.setItem(key, toStoredJson(items));
      } catch (error) {
        if (isQuotaExceeded(error)) throw new StorageFullError();
        throw error;
      }
    },
    transaction: undoLog.run,
  };
}

/** 保存されている、いちばん新しい前の版。無ければ undefined */
function olderVersionIn(storage: Storage) {
  const versions = Array.from({ length: storage.length }, (_, i) =>
    storage.key(i),
  )
    .map((key) => /^v(\d+):/.exec(key ?? "")?.[1])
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
  // 途中で容量を超えたら、今の版のキーを書く前に戻し、前の版のデータを残す。一部だけ移った状態で始めないため
  store.transaction(() =>
    names.forEach((name) => store.write(name, migrated[name] ?? [])),
  );
  names.forEach((name) => storage.removeItem(`${prefixOf(older)}${name}`));
  return older;
}
