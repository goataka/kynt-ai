import { exportBackup, importBackup } from "../data/backup";
import { loadTestData } from "../demo/test-data";
import type { AppState } from "./useAppState";

type Props = Readonly<{
  state: AppState;
  onError: (message: string | undefined) => void;
}>;

function download(fileName: string, content: string) {
  const url = URL.createObjectURL(
    new Blob([content], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

export function DataPanel({ state, onError }: Props) {
  const exportJson = () => {
    const backup = exportBackup(state.store, state.dependencies.now());
    download(`kynt-ai-${backup.exportedAt}.json`, JSON.stringify(backup));
  };

  const importJson = async (file: File | undefined) => {
    if (!file) return;
    const json = await file.text();
    onError(state.run(() => importBackup(state.store, json)));
  };

  const resetToTestData = async () => {
    const confirmed = window.confirm(
      "今のデータをすべて消し、試しのデータに置き換えます。監査ログも消えます。よろしいですか。",
    );
    if (!confirmed) return;
    onError(
      await state.runAsync(() =>
        loadTestData(state.store, state.dependencies.now()),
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
        JSONを読み込む（今のデータは置き換わります）
        <input
          type="file"
          accept="application/json"
          onChange={(event) => void importJson(event.target.files?.[0])}
        />
      </label>
      <h3>試しのデータに戻す</h3>
      <p>受け入れの確認や検証を、同じ状態から始め直す時に使います。</p>
      <button type="button" onClick={() => void resetToTestData()}>
        試しのデータで置き換える
      </button>
    </section>
  );
}
