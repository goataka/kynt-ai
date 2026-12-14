import { createContext, useContext, useState } from "react";
import type { Failure } from "./useAppState";

/** 画面の上に出る誤りの文の id。誤りのある欄から、この文を説明として結び付ける */
export const errorMessageId = "app-error";

/** 今、画面の上に出ている誤りの文。欄の印が、消えた誤りや別の誤りのものにならないよう比べる */
export const ShownErrorContext = createContext<string | undefined>(undefined);

type Marked = Readonly<{ keys: readonly string[]; message: string }>;

type FieldOptions = Readonly<{
  /** 同じ項目の欄が複数ある時の区別。例：承認待ちの申請の番号 */
  scope?: string;
  /** 誤りの無い時も結び付けておく、欄の補足の id */
  hint?: string;
}>;

/**
 * 入力の誤りがどの欄のものかを、欄に付ける（使いやすさの見直し、要件 K-05）
 * 誤りのある欄には aria-invalid を付け、画面の上の誤りの文を aria-describedby で結び付ける
 * 読み上げでは、欄に移ると「入力が正しくない」ことと、誤りの文が読まれる
 */
export function useFieldErrors() {
  const shown = useContext(ShownErrorContext);
  const [marked, setMarked] = useState<Marked>();
  /** state.run に渡す。成功した時と、欄の無い誤りの時は印を消す */
  const record =
    (scope = "") =>
    (failure: Failure | undefined) =>
      setMarked(
        failure === undefined || failure.fields.length === 0
          ? undefined
          : {
              keys: failure.fields.map((field) => `${scope}:${field}`),
              message: failure.message,
            },
      );
  /** 項目に誤りの印が要るか。欄でない所（一覧の行など）に印を付ける時に使う */
  const isInvalid = (field: string, scope = "") =>
    marked !== undefined &&
    marked.message === shown &&
    marked.keys.includes(`${scope}:${field}`);
  /** 欄に付ける属性。field は処理の入力の項目の名前 */
  const fieldProps = (field: string, options: FieldOptions = {}) => {
    const invalid = isInvalid(field, options.scope);
    const describedBy = [options.hint, invalid ? errorMessageId : undefined]
      .filter((id) => id !== undefined)
      .join(" ");
    return {
      "aria-invalid": invalid ? (true as const) : undefined,
      "aria-describedby": describedBy === "" ? undefined : describedBy,
    };
  };
  return { record, fieldProps, isInvalid };
}
