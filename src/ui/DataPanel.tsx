import { exportBackup, importBackup } from "../data/backup";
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
    </section>
  );
}
