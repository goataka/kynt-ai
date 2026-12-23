import { useState, type FormEvent } from "react";
import { maxAutoLogoutMinutes } from "../domain/company-settings";
import type { Employee } from "../domain/employee";
import type { ChangeNote } from "../domain/rule-change";
import { saveAutoLogoutMinutes } from "../usecases/settings";
import { ChangeNoteFields } from "./ChangeNoteFields";
import type { AppState } from "./useAppState";

type FormProps = Readonly<{
  state: AppState;
  user: Employee;
  onError: (message: string | undefined) => void;
  onDone: (message: string | undefined) => void;
}>;

/**
 * 操作が無いまま自動でログアウトするまでの分。共用の端末で、前の人のまま打刻されるのを防ぐ。要件 K-31、AC-K66
 * 利用者：1台のパソコンを何人かで使う会社の従業員とシステム管理者
 */
export function AutoLogoutForm({ state, user, onError, onDone }: FormProps) {
  const current =
    state.dependencies.repositories.settings.get().autoLogoutMinutes;
  const [value, setValue] = useState(
    current === undefined ? "" : String(current),
  );
  const [note, setNote] = useState<ChangeNote>({});
  const submit = (event: FormEvent) => {
    event.preventDefault();
    let changed = false;
    const minutes = value.trim() === "" ? undefined : Number(value);
    const message = state.run(() => {
      changed = saveAutoLogoutMinutes(state.dependencies, user, minutes, note);
    });
    onError(message);
    if (message === undefined) setNote({});
    onDone(
      message !== undefined
        ? undefined
        : !changed
          ? "自動のログアウトは変わっていません。"
          : minutes === undefined
            ? "自動でログアウトしないようにしました。"
            : `操作が無いまま${minutes}分たつと、自動でログアウトするようにしました。`,
    );
  };
  return (
    <form onSubmit={submit}>
      <h3>自動のログアウト</h3>
      <p className="hint">
        1台のパソコンを何人かで使う時に、前の人がログアウトし忘れても、次の人が前の人として打刻しないようにします。操作が無いまま決めた分がたつと、自動でログアウトし、監査ログに残します。データはブラウザごとに保存するので、この設定はこのブラウザだけに効きます。空にすると使いません。
      </p>
      <label>
        ログアウトするまでの操作の無い時間（分）
        <input
          type="number"
          min={1}
          max={maxAutoLogoutMinutes}
          step={1}
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
      </label>
      <ChangeNoteFields
        subject="自動のログアウト"
        note={note}
        onChange={setNote}
      />
      <button type="submit" className="secondary">
        自動のログアウトを決める
      </button>
    </form>
  );
}
