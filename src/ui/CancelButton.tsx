import { useState } from "react";

type Props = Readonly<{
  /** 入力を変えたか。変えていなければ、1回で閉じる */
  dirty: boolean;
  onCancel: () => void;
}>;

/**
 * 編集をやめるボタン。入力を変えた時は、1回目の押下で捨ててよいかを確かめ、2回目で捨てる
 * 「やめる」で、確かめなしに入力が消えたのを防ぐ（不具合 D-069、AC-K72）
 */
export function CancelButton({ dirty, onCancel }: Props) {
  const [asking, setAsking] = useState(false);
  if (!dirty || !asking) {
    return (
      <button
        type="button"
        onClick={() => (dirty ? setAsking(true) : onCancel())}
      >
        やめる
      </button>
    );
  }
  return (
    <>
      <p role="alert">変えた所があります。捨てて閉じますか。</p>
      <div className="buttons">
        <button type="button" onClick={onCancel}>
          入力を捨てて閉じる
        </button>
        <button type="button" onClick={() => setAsking(false)}>
          編集を続ける
        </button>
      </div>
    </>
  );
}
