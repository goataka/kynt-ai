/**
 * ブラウザの保存の容量を、どれだけ使っているか。AC-K19
 * LocalStorage の容量は、サイト（https://goataka.github.io）ごとに決まる
 * 数えるのは、この版の接頭辞のキーだけ（browser-storage.ts の appLocalStorage を渡す）。確認用の版（/preview/）や同じサイトのほかのページのキーの値は読まない
 * ほかの分で先に満ちた時も、保存できなかった操作は元に戻し、それまでのデータは残す（AC-K03）
 * 上限はブラウザが教えないため、目安を使う。Chrome と Firefox は約524万文字、Safari は約524万バイト（docs/references/data-volume.md）
 * 保存する文字は ASCII に収める（AC-K23）ので、Safari でも1文字1バイトになり、どのブラウザでも文字数で見積もれる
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
