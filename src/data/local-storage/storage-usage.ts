/**
 * ブラウザの保存の容量を、どれだけ使っているか。AC-K19
 * LocalStorage の容量は、サイト（https://goataka.github.io）ごとに決まる。同じサイトのほかのページが使う分も数える
 * 上限はブラウザが教えないため、目安を使う。Chrome と Firefox は約524万文字、Safari は約524万バイト（docs/references/data-volume.md）
 * 保存する文字は Latin-1 に収める（AC-K23）ので、Safari でも1文字1バイトになり、どのブラウザでも文字数で見積もれる
 */

/** 容量の上限の目安（文字数）。ブラウザの中で最も小さいものに合わせ、少し低めにする */
export const storageLimitCharacters = 5_000_000;

/** 予告を出す、使っている割合 */
export const storageWarningRatio = 0.8;

/** 使っている文字数。キーと値の文字数の合計 */
export function usedCharacters(storage: Storage): number {
  let total = 0;
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i);
    if (key === null) continue;
    total += key.length + (storage.getItem(key)?.length ?? 0);
  }
  return total;
}

/** 使っている割合（0から1）。読めない時は undefined */
export function storageUsageRatio(storage: Storage): number | undefined {
  try {
    return usedCharacters(storage) / storageLimitCharacters;
  } catch {
    return undefined;
  }
}
