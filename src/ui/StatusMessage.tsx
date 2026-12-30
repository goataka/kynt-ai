import { useCallback, useState } from "react";

type Shown = Readonly<{ text: string; count: number }>;

/**
 * 操作が済んだことを伝える文。同じ文を続けて出しても、読み上げに知らせ直せるよう、出した回数を持つ
 * 利用者：読み上げで使う人。済んだことが画面の変化でしか分からないと、操作が通ったかが分からない
 * 受け入れ基準 AC-K31
 */
export function useStatusMessage() {
  const [shown, setShown] = useState<Shown>();
  const show = useCallback((text: string | undefined) => {
    setShown((current) =>
      text === undefined
        ? undefined
        : { text, count: (current?.count ?? 0) + 1 },
    );
  }, []);
  return [shown, show] as const;
}

/**
 * 済んだことを知らせる欄。文が無い時も置いたままにする
 * 欄を文と一緒に足すと、読み上げが知らせないことがあるため（WCAG 4.1.3）。受け入れ基準 AC-K31
 */
export function StatusMessage({
  shown,
  sticky = false,
}: Readonly<{
  shown: Shown | undefined;
  /** 長い一覧の下の方で操作した時も見えるよう、画面の上の端に留める。済んだカードが一覧から消える画面で使う（AC-G26） */
  sticky?: boolean;
}>) {
  return (
    <p
      role="status"
      className={
        sticky && shown ? "status-message is-sticky" : "status-message"
      }
    >
      {shown && <span key={shown.count}>{shown.text}</span>}
    </p>
  );
}
