import { storageLimitCharacters } from "../data/local-storage/storage-usage";
import { toBusinessDate, toBusinessTime } from "../domain/business-date";
import type { Employee } from "../domain/employee";
import {
  clearForOwnCompany,
  exportData,
  exportUnrecordedMessage,
  importData,
  lastBackedUpAt,
  isDemoData,
  ownRecordsKeptMessage,
  resetToTestData,
} from "../usecases/data-management";
import { downloadText } from "./download";
import { StatusMessage, useStatusMessage } from "./StatusMessage";
import { percentOf } from "./storage-notice";
import type { AppState } from "./useAppState";

type Props = Readonly<{
  state: AppState;
  user: Employee;
  onError: (message: string | undefined) => void;
  storageUsage: () => number | undefined;
}>;

export function DataPanel({ state, user, onError, storageUsage }: Props) {
  // 書き出しと読み込みが済んだことを、読み上げにも知らせる。AC-K31
  const [status, setStatus] = useStatusMessage();
  const exportJson = () => {
    let recorded = true;
    const failure = state.run(() => {
      const result = exportData(state.dependencies, state.store, user.id);
      recorded = result.recorded;
      downloadText(
        `kynt-ai-${result.backup.exportedAt}.json`,
        JSON.stringify(result.backup),
        "application/json",
      );
    });
    onError(failure ?? (recorded ? undefined : exportUnrecordedMessage));
    setStatus(failure === undefined ? "JSONを書き出しました。" : undefined);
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
    const failure = state.run(() =>
      importData(state.dependencies, state.store, user.id, json),
    );
    onError(failure);
    setStatus(
      failure === undefined ? `「${file.name}」を読み込みました。` : undefined,
    );
  };

  const resetData = async () => {
    const confirmed = window.confirm(
      "今のデータを消し、試しのデータに置き換えます。監査ログは消さずに残します。よろしいですか。",
    );
    if (!confirmed) return;
    const failure = await state.runAsync(() =>
      resetToTestData(state.dependencies, state.store, user.id),
    );
    onError(failure);
    setStatus(
      failure === undefined ? "試しのデータに置き換えました。" : undefined,
    );
  };

  const clearData = () => {
    const confirmed = window.confirm(
      "監査ログのほかのデータをすべて消し、ログアウトします。この後、会社と最初の管理者を登録し直します。消す前に書き出しましたか。よろしいですか。",
    );
    if (!confirmed) return;
    // 消すとこの人もいなくなり、ログインの画面の「はじめに」へ戻る。AC-K35
    onError(
      state.run(() =>
        clearForOwnCompany(state.dependencies, state.store, user.id),
      ),
    );
  };

  return (
    <section aria-labelledby="data-heading">
      <h2 id="data-heading">データの書き出しと読み込み</h2>
      <p>データはこのブラウザにだけあります。定期的に書き出してください。</p>
      <dl>
        <dt>最後に書き出した日時</dt>
        <dd>{lastBackupLabel(lastBackedUpAt(state.dependencies))}</dd>
        <dt>使っている保存の容量</dt>
        <dd>{usageLabel(storageUsage())}</dd>
      </dl>
      <p className="hint">
        入る量の目安は、従業員の人数と使う月数を掛けて約100人月分です（30人なら3か月、10人なら10か月）。打刻と監査ログは消えないので、使う月が増えるほど入る人数は減ります。8割を超えるとお知らせが出ます。
      </p>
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
      {isDemoData(state.dependencies) ? (
        <>
          <h3>試しのデータに戻す</h3>
          <p>受け入れの確認や検証を、同じ状態から始め直す時に使います。</p>
          <button type="button" onClick={() => void resetData()}>
            試しのデータで置き換える
          </button>
          <h3>自社で始め直す</h3>
          <p>
            試しのデータで試した後に、自社の会社と管理者を登録して使い始める時に使います。監査ログのほかのデータを消すので、先に書き出してください。
          </p>
          <button type="button" onClick={clearData}>
            データを消して自社で始める
          </button>
        </>
      ) : (
        <p className="hint">{ownRecordsKeptMessage}</p>
      )}
      <StatusMessage shown={status} />
    </section>
  );
}

/** 最後に書き出した日時。読み込みと試しのデータへの置き換えも含む。AC-K18 */
function lastBackupLabel(at: string | undefined) {
  if (at === undefined) return "まだ書き出していません";
  return `${toBusinessDate(at)} ${toBusinessTime(at)}`;
}

/** 使っている容量の割合と、上限の目安。AC-K19 */
function usageLabel(ratio: number | undefined) {
  if (ratio === undefined) return "このブラウザでは分かりません";
  const limit = Math.round(storageLimitCharacters / 10_000);
  return `約${percentOf(ratio)}%（上限の目安は約${limit}万文字）`;
}
