import type { ReactNode } from "react";

/**
 * 長い説明を、要約の一文と「くわしく」に分ける。要約だけを読んでも誤解しないように書く
 * たたむのは仕組みの説明や条文の引用だけにする。いま対応しないと法令に反したり期限を過ぎたりする警告は、たたまずに出す
 * 1画面の文字の量を減らす（AC-K80、AC-K81）
 */
export function LongHint({
  summary,
  children,
}: Readonly<{ summary: ReactNode; children: ReactNode }>) {
  return (
    <>
      <p className="hint">{summary}</p>
      <details className="hint-more">
        <summary>くわしく</summary>
        <p className="hint">{children}</p>
      </details>
    </>
  );
}
