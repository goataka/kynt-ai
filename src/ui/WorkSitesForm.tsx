import { useState, type FormEvent } from "react";
import type { Employee } from "../domain/employee";
import type { ChangeNote } from "../domain/rule-change";
import { saveWorkSites, splitWorkSites } from "../usecases/settings";
import { ChangeNoteFields } from "./ChangeNoteFields";
import type { AppState } from "./useAppState";
import { LongHint } from "./LongHint";

type FormProps = Readonly<{
  state: AppState;
  user: Employee;
  onError: (message: string | undefined) => void;
  onDone: (message: string | undefined) => void;
}>;

/**
 * 勤務先（店舗、現場）の一覧。要件 A-13、受け入れ基準 AC-A13
 * 利用者：店舗や現場ごとの時間を集計する人事・労務。場所の名前の書き方が人ごとにずれ、集計がばらける（U-59）
 */
export function WorkSitesForm({ state, user, onError, onDone }: FormProps) {
  const current =
    state.dependencies.repositories.settings.get().workSites ?? [];
  const [text, setText] = useState(current.join("\n"));
  const [note, setNote] = useState<ChangeNote>({});
  const sites = splitWorkSites(text);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    let changed = false;
    const message = state.run(() => {
      changed = saveWorkSites(
        state.dependencies,
        user,
        splitWorkSites(text),
        note,
      );
    });
    onError(message);
    if (message === undefined) setNote({});
    onDone(
      message !== undefined
        ? undefined
        : changed
          ? "勤務先の一覧を決めました。"
          : "勤務先の一覧は変わっていません。",
    );
  };
  return (
    <form onSubmit={submit}>
      <h3>勤務先の一覧</h3>
      <LongHint
        summary={
          "店舗や現場の名前を1行に1つ書くと、打刻の時に場所の名前から選べます。"
        }
      >
        読点かカンマで区切っても書けます。書き方がそろうので、状況の一覧の勤務先ごとの時間がばらけません。一覧に無い訪問先なども、これまでどおり手で書けます。
      </LongHint>
      <label>
        勤務先の名前（1行に1つ、読点かカンマで区切ってもよい）
        <textarea
          rows={5}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </label>
      {sites.length > 0 && (
        <p className="hint" role="note" aria-label="決める勤務先">
          {`決めると、次の${sites.length}か所になります：${sites.join(" / ")}`}
        </p>
      )}
      <ChangeNoteFields subject="勤務先の一覧" note={note} onChange={setNote} />
      <button type="submit" className="secondary">
        勤務先の一覧を決める
      </button>
    </form>
  );
}
