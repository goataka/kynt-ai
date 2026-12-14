import type { InputProblem } from "../domain/input-problem";

/**
 * 入力の誤りに、入力のどの項目の誤りかを付ける
 * 画面は、その項目の欄に誤りの印を付け、誤りの文と結び付ける（使いやすさの見直し、要件 K-05）
 * field は、使う処理の入力の項目の名前（例：申請の reason）
 */
export function withField<E extends Error>(error: E, field: string): E {
  return withFields(error, [field]);
}

/** 入力の誤りに、誤りのある項目を付ける。複数の欄の誤りをまとめた時に使う。重なりは1つにする */
export function withFields<E extends Error>(
  error: E,
  fields: readonly string[],
): E {
  // 誤りの比べ方（文と種類）を変えないよう、数え上げない属性にする
  return Object.defineProperty(error, "fields", {
    value: [...new Set(fields)],
    enumerable: false,
  });
}

/** 見つけた入力の問題を、1つの誤りにする。文は1行に1つの問題で、全ての問題の項目を付ける */
export function problemsError<E extends Error>(
  create: (message: string) => E,
  problems: readonly InputProblem[],
): E {
  return withFields(
    create(problems.map(({ message }) => message).join("\n")),
    problems.flatMap(({ fields }) => fields),
  );
}

/** 誤りに付いた、入力の項目の名前。付いていなければ空 */
export function fieldsOf(error: unknown): readonly string[] {
  if (typeof error !== "object" || error === null || !("fields" in error)) {
    return [];
  }
  const { fields } = error;
  return Array.isArray(fields)
    ? fields.filter((field): field is string => typeof field === "string")
    : [];
}
