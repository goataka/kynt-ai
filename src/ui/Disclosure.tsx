import { useState, type ReactNode } from "react";

/**
 * 当てはまる人だけが入れる項目のまとまり。初めは閉じ、見出しに「どんな人が入れるか」を出す。
 * 値が入っている時と、中の欄に誤りがある時は開く。長い登録の欄から必須を探す手間を減らす（PURE の P-10、AC-K74）
 * 法令に関わる項目も消さない。閉じていても見出しで、当てはまる人が入れることが分かるようにする
 */
export function Disclosure({
  summary,
  filled,
  invalid,
  children,
}: Readonly<{
  /** 見出し。「（当てはまる人）」のように、入れる人の条件を含める */
  summary: string;
  /** 値が入っているか。入っていれば初めから開く */
  filled: boolean;
  /** 中の欄に誤りがあるか。あれば開く */
  invalid: boolean;
  children: ReactNode;
}>) {
  const [open, setOpen] = useState(filled);
  return (
    <details
      className="form-disclosure"
      open={open || invalid}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        {summary}
        {filled && <span className="hint">（入っています）</span>}
      </summary>
      {children}
    </details>
  );
}
