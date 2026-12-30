import { useEffect, useId, useRef, type ReactNode } from "react";
import { focusInView, proceedMark } from "./focus-in-view";

type Props = Readonly<{
  /** 進めるボタンの文字。例：承認を確定する */
  confirmLabel: string;
  /** 読んでから確かめる一覧がある時の、欄の名前。キーボードの位置を、ボタンでなく欄の初めに置く（AC-G28） */
  readFirst?: string;
  onConfirm: () => void;
  onCancel: () => void;
  /** だれの何が、進めるとどうなるかの文。キーボードの位置はボタンに移るので、読み上げでは、この文をボタンの説明として読む（AC-K106） */
  children: ReactNode;
}>;

/**
 * 申請の承認と差し戻し、まとめての承認、まとめての締めの前の確かめ
 * 押したボタンは消えるので、キーボードの位置を進めるボタンに移す。押した所には、進めるボタンが来ないようにする（AC-K32、AC-K104、AC-G27）
 */
export function ConfirmBox({
  confirmLabel,
  readFirst,
  onConfirm,
  onCancel,
  children,
}: Props) {
  const confirmRef = useRef<HTMLButtonElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const textId = useId();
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
      <div id={textId}>{children}</div>
      <div className="buttons">
        <button
          type="button"
          className="primary"
          ref={confirmRef}
          // 一覧を読んでから確かめる時は、欄の初めに移るので、一覧をもう一度読み上げない
          aria-describedby={readFirst === undefined ? textId : undefined}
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
