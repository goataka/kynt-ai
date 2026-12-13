import { exportBackup } from "../data/backup";
import type { Employee } from "../domain/employee";
import { importData, resetToTestData } from "../usecases/data-management";
import { downloadText } from "./download";
import type { AppState } from "./useAppState";

type Props = Readonly<{
  state: AppState;
  user: Employee;
  onError: (message: string | undefined) => void;
}>;

export function DataPanel({ state, user, onError }: Props) {
  const exportJson = () => {
    const backup = exportBackup(state.store, state.dependencies.now());
    downloadText(
      `kynt-ai-${backup.exportedAt}.json`,
      JSON.stringify(backup),
      "application/json",
    );
  };

  const importJson = async (input: HTMLInputElement) => {
    const file = input.files?.[0];
    if (!file) return;
    const confirmed = window.confirm(
      `「${file.name}」で今のデータを置き換えます。監査ログは消さずに残します。よろしいですか。`,
    );
    // 同じファイルを選び直しても読み込めるよう、選んだファイルを外す
    input.value = "";
    if (!confirmed) return;
    const json = await file.text();
    onError(
      state.run(() =>
        importData(state.dependencies, state.store, user.id, json),
      ),
    );
  };

  const resetData = async () => {
    const confirmed = window.confirm(
      "今のデータを消し、試しのデータに置き換えます。監査ログは消さずに残します。よろしいですか。",
    );
    if (!confirmed) return;
    onError(
      await state.runAsync(() =>
        resetToTestData(state.dependencies, state.store, user.id),
      ),
    );
  };

  return (
    <section aria-labelledby="data-heading">
      <h2 id="data-heading">データの書き出しと読み込み</h2>
      <p>データはこのブラウザにだけあります。定期的に書き出してください。</p>
      <button type="button" onClick={exportJson}>
        JSONで書き出す
      </button>
      <label>
        JSONを読み込む（今のデータは置き換わります。監査ログは残し、JSONにあって今に無いものを足します）
        <input
          type="file"
          accept="application/json"
          onChange={(event) => void importJson(event.currentTarget)}
        />
      </label>
      <h3>試しのデータに戻す</h3>
      <p>受け入れの確認や検証を、同じ状態から始め直す時に使います。</p>
      <button type="button" onClick={() => void resetData()}>
        試しのデータで置き換える
      </button>
    </section>
  );
}
