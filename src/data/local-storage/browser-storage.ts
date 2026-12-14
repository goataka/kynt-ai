/**
 * ブラウザの保存（LocalStorage と sessionStorage）に触れるのは、このモジュールだけにする
 * 公開版と確認用の版（/preview/）は同じサイト（https://goataka.github.io）にあり、保存の場所を共有する
 * そのため、キーの接頭辞を版ごとに分け、自分の接頭辞のキーだけを読み、書き、消す。ほかの接頭辞のキーの値は読まない
 * 接頭辞は約束であって壁ではない。確認用はプライベートウィンドウで開くよう勧める。docs/security/threat-model.md
 * ほかのファイルで localStorage と sessionStorage を直接使わないことは、storage-access.test.ts が確かめる
 */

// どの公開先のために作ったか。値は作る時に vite.config.ts の define で入る（src/build/site.ts）
declare const __APP_SITE__: string;

/** 公開版のキーの接頭辞。今までのデータをそのまま読むため、変えない */
export const releaseKeyPrefix = "kynt-ai:";

/** 確認用の版のキーの接頭辞。公開版の接頭辞で始まらないようにする（公開版の絞り込みに当たらないため） */
export const previewKeyPrefix = "kynt-ai-preview:";

/** この版が使う接頭辞 */
// 作る時の define が無いところ（画面の自動確認のテストのコードなど）で読み込んでも止まらないよう、typeof で確かめる
export const appKeyPrefix =
  typeof __APP_SITE__ !== "undefined" && __APP_SITE__ === "preview"
    ? previewKeyPrefix
    : releaseKeyPrefix;

/**
 * 決めた接頭辞のキーだけを扱う保存先。キーは接頭辞を除いた名前で受け渡す
 * 数と並びは自分のキーだけを数える。ほかのキーは名前を見て除くだけで、値は読まない
 * すべて消す（clear）も、自分のキーだけを消す
 */
export function scopedStorage(storage: Storage, prefix: string): Storage {
  const ownKeys = () => {
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (key?.startsWith(prefix)) keys.push(key.slice(prefix.length));
    }
    return keys;
  };
  return {
    get length() {
      return ownKeys().length;
    },
    key: (index: number) => ownKeys()[index] ?? null,
    getItem: (key: string) => storage.getItem(prefix + key),
    setItem: (key: string, value: string) =>
      storage.setItem(prefix + key, value),
    removeItem: (key: string) => storage.removeItem(prefix + key),
    clear: () => ownKeys().forEach((key) => storage.removeItem(prefix + key)),
  };
}

/** ほかのタブの保存の変更が、この版のものか。キーが無い（すべて消した）時も当たる。要件 K-15、受け入れ基準 AC-K21 */
export function isOwnStorageKey(
  key: string | null,
  prefix: string = appKeyPrefix,
) {
  return key === null || key.startsWith(prefix);
}

/** この版の LocalStorage。データの保存、移行、書き出し、容量の計算に使う */
export function appLocalStorage(): Storage {
  return scopedStorage(window.localStorage, appKeyPrefix);
}

/** この版の sessionStorage。ログインの状態に使う。同じタブで公開版と確認用を行き来しても混ざらない */
export function appSessionStorage(): Storage {
  return scopedStorage(window.sessionStorage, appKeyPrefix);
}
