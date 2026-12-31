import { useState, type MouseEvent } from "react";
import { ignoreRepeatedPress } from "./press-guard";

type Props = Readonly<{
  /** 入力を変えたか。変えていなければ、1回で閉じる */
  dirty: boolean;
  onCancel: () => void;
}>;

/**
 * 編集をやめるボタン。入力を変えた時は、1回目の押下で捨ててよいかを確かめ、2回目で捨てる
 * 「やめる」で、確かめなしに入力が消えたのを防ぐ（不具合 D-069、AC-K72）
 * 閉じると、開く前に見ていた所へ戻り、押した所にほかの人の「変える」などが来る。続けて押しても押されないようにする（D-091）
 */
export function CancelButton({ dirty, onCancel }: Props) {
  const [asking, setAsking] = useState(false);
  const close = (event: MouseEvent) => {
    ignoreRepeatedPress(event.nativeEvent);
    onCancel();
  };
  if (!dirty || !asking) {
    return (
      <button
        type="button"
        onClick={(event) => (dirty ? setAsking(true) : close(event))}
      >
        やめる
      </button>
    );
  }
  return (
    <>
      <p role="alert">変えた所があります。捨てて閉じますか。</p>
      <div className="buttons">
        <button type="button" onClick={close}>
          入力を捨てて閉じる
        </button>
        <button type="button" onClick={() => setAsking(false)}>
          編集を続ける
        </button>
      </div>
    </>
  );
}
