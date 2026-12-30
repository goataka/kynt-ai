import { useEffect, useRef, type ReactNode } from "react";
import { focusInView, proceedMark } from "./focus-in-view";

type Props = Readonly<{
  /** 進めるボタンの文字。例：承認を確定する */
  confirmLabel: string;
  /** 何の確かめかを表す文の id。同じ文字のボタンが並ぶ時に付ける */
  describedBy?: string;
  /** 読んでから確かめる一覧がある時の、欄の名前。キーボードの位置を、ボタンでなく欄の初めに置く（AC-G28） */
  readFirst?: string;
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
  readFirst,
  onConfirm,
  onCancel,
  children,
}: Props) {
  const confirmRef = useRef<HTMLButtonElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(
    () => focusInView(boxRef.current ?? confirmRef.current, confirmRef.current),
    [],
  );
  const reading =
    readFirst === undefined
      ? {}
      : {
          ref: boxRef,
          role: "group",
          "aria-label": readFirst,
          tabIndex: -1,
        };
  return (
    <div {...reading}>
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
