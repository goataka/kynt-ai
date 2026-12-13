/**
 * 入力の誤りに、入力のどの項目の誤りかを付ける
 * 画面は、その項目の欄に誤りの印を付け、誤りの文と結び付ける（使いやすさの見直し、要件 K-05）
 * field は、使う処理の入力の項目の名前（例：申請の reason）
 */
export function withField<E extends Error>(error: E, field: string): E {
  // 誤りの比べ方（文と種類）を変えないよう、数え上げない属性にする
  return Object.defineProperty(error, "field", {
    value: field,
    enumerable: false,
  });
}

/** 誤りに付いた、入力の項目の名前。付いていなければ undefined */
export function fieldOf(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("field" in error)) {
    return undefined;
  }
  return typeof error.field === "string" ? error.field : undefined;
}
