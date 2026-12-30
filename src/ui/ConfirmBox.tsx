import { useEffect, useRef, type ReactNode } from "react";
import { focusInView, proceedMark } from "./focus-in-view";

type Props = Readonly<{
  /** 進めるボタンの文字。例：承認を確定する */
  confirmLabel: string;
  /** 何の確かめかを表す文の id。同じ文字のボタンが並ぶ時に付ける */
  describedBy?: string;
  onConfirm: () => void;
  onCancel: () => void;
  /** 進めると何が起きるかの文 */
  children: ReactNode;
}>;

/**
 * 申請の承認と差し戻し、まとめての承認、まとめての締めの前の確かめ
 * 押したボタンは消えるので、キーボードの位置を進めるボタンに移す。押した所には、進めるボタンが来ないようにする（AC-K32、AC-K104、AC-G27）
 */
export function ConfirmBox({
  confirmLabel,
  describedBy,
  onConfirm,
  onCancel,
  children,
}: Props) {
  const confirmRef = useRef<HTMLButtonElement>(null);
  useEffect(() => focusInView(confirmRef.current, confirmRef.current), []);
  return (
    <div>
      {children}
      <div className="buttons">
        <button
          type="button"
          className="primary"
          ref={confirmRef}
          aria-describedby={describedBy}
          onClick={onConfirm}
          {...proceedMark}
        >
          {confirmLabel}
        </button>
        <button type="button" onClick={onCancel}>
          やめる
        </button>
      </div>
    </div>
  );
}
