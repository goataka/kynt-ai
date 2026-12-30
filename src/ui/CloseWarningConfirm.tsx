import { useEffect, useRef } from "react";

type Props = Readonly<{
  /** 知らせの上に出す、進めると何が起きるかの説明。不具合 D-035 */
  notice?: string | undefined;
  warnings: readonly string[];
  /** 進めるボタンの文字。例：このまま確定する */
  proceedLabel: string;
  onProceed: () => void;
  onCancel: () => void;
  /** 要確認の日を残したまま承認や締めで進める時の理由の欄。新-46、AC-G19 */
  reason?:
    Readonly<{ value: string; onChange: (value: string) => void }> | undefined;
}>;

/**
 * 確定、承認、締めの前の知らせ。期間の途中や要確認の日がある時に、画面の中で出して、進めるかを聞く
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
  useEffect(() => (reasonRef.current ?? proceedRef.current)?.focus(), []);
  return (
    <div role="alert">
      {notice !== undefined && <p>{notice}</p>}
      {warnings.length > 0 && (
        <ul>
          {warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      )}
      {reason !== undefined && (
        <label>
          直さないまま進める理由（必須）
          <textarea
            ref={reasonRef}
            value={reason.value}
            onChange={(e) => reason.onChange(e.target.value)}
          />
        </label>
      )}
      <div className="buttons">
        <button type="button" ref={proceedRef} onClick={onProceed}>
          {proceedLabel}
        </button>
        <button type="button" onClick={onCancel}>
          やめる
        </button>
      </div>
    </div>
  );
}
