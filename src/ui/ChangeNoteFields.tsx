import type { ChangeNote } from "../domain/rule-change";

type Props = Readonly<{
  /** 何の変更か。欄の名前に入れ、同じ画面の欄を見分けられるようにする */
  subject: string;
  note: ChangeNote;
  onChange: (note: ChangeNote) => void;
  disabled?: boolean | undefined;
}>;

/**
 * 会社のルールを変える時の、変更の理由と承認の欄。どちらも書かなくてよい。監査ログの理由に残る
 * 同じ欄がルールごとに並び、決める欄を探しにくいので、書く時だけ開く。書いたまま閉じても、書いたことが分かる
 * 要件 I-07、受け入れ基準 AC-I07、AC-I09
 */
export function ChangeNoteFields({ subject, note, onChange, disabled }: Props) {
  const written = Boolean(note.reason || note.approval);
  return (
    <details className="change-note">
      <summary>{`${subject}の変更の理由と承認（${written ? "記入あり" : "任意"}。監査ログに残ります）`}</summary>
      <fieldset disabled={disabled} aria-label={`${subject}の変更の理由と承認`}>
        <label>
          {`${subject}の変更の理由`}
          <input
            value={note.reason ?? ""}
            onChange={(event) =>
              onChange({ ...note, reason: event.target.value })
            }
          />
        </label>
        <label>
          {`${subject}の変更の承認`}
          <input
            value={note.approval ?? ""}
            placeholder="例：労使協定の締結、社長の決裁"
            onChange={(event) =>
              onChange({ ...note, approval: event.target.value })
            }
          />
        </label>
      </fieldset>
    </details>
  );
}
