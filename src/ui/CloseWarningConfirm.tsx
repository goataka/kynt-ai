import { useEffect, useId, useRef } from "react";
import type { useFieldErrors } from "./field-error";
import { focusInView, proceedMark } from "./focus-in-view";

type ErrorProps = ReturnType<ReturnType<typeof useFieldErrors>["fieldProps"]>;

type Props = Readonly<{
  /** 知らせの上に出す、進めると何が起きるかの説明。不具合 D-035 */
  notice?: string | undefined;
  warnings: readonly string[];
  /** 進めるボタンの文字。例：このまま確定する */
  proceedLabel: string;
  onProceed: () => void;
  onCancel: () => void;
  /**
   * 進める前に書く欄。要確認の日を残したまま承認や締めで進める時の理由（新-46、AC-G19）と、差し戻す時に本人に伝えること（新-89、AC-G26）
   * label を省くと、進める理由の欄になる
   */
  reason?:
    | Readonly<{
        label?: string;
        value: string;
        onChange: (value: string) => void;
        /** 書かずに進めた時に、欄へ誤りの印と文を付ける（AC-K11） */
        errorPropsOf: (hint: string | undefined) => ErrorProps;
      }>
    | undefined;
}>;

/**
 * 確定、承認、締め、差し戻しの前の知らせ。期間の途中や要確認の日がある時に、画面の中で出して、進めるかを聞く
 * 利用者：本人、上長、人事・労務。直していない日を、気づかないまま給与の集計に使わないようにする。AC-G12、不具合 D-026
 */
export function CloseWarningConfirm({
  warnings,
  notice,
  proceedLabel,
  onProceed,
  onCancel,
  reason,
}: Props) {
  // 押したボタンは消えるので、キーボードの位置を進めるボタンに移す。理由の欄がある時は、先に書く欄に移す。AC-K32
  const proceedRef = useRef<HTMLButtonElement>(null);
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  useEffect(
    () =>
      focusInView(reasonRef.current ?? proceedRef.current, proceedRef.current),
    [],
  );
  // 知らせが無い時は、誤りと同じ赤い囲みにしない。読み上げでは、初めに移る所（書く欄か、進めるボタン）の説明として文を読む（AC-G29）
  const noticeId = useId();
  const isCalm = warnings.length === 0;
  const describedBy = isCalm && notice !== undefined ? noticeId : undefined;
  return (
    <div className="close-confirm" role={isCalm ? undefined : "alert"}>
      {notice !== undefined && <p id={noticeId}>{notice}</p>}
      {warnings.length > 0 && (
        <ul>
          {warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      )}
      {reason !== undefined && (
        <label>
          {reason.label ?? "直さないまま進める理由（必須）"}
          <textarea
            ref={reasonRef}
            {...reason.errorPropsOf(describedBy)}
            value={reason.value}
            onChange={(e) => reason.onChange(e.target.value)}
          />
        </label>
      )}
      <div className="buttons">
        <button
          type="button"
          className={isCalm ? "primary" : undefined}
          aria-describedby={describedBy}
          ref={proceedRef}
          onClick={onProceed}
          {...proceedMark}
        >
          {proceedLabel}
        </button>
        <button type="button" onClick={onCancel}>
          やめる
        </button>
      </div>
    </div>
  );
}
