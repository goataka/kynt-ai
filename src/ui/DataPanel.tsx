import { useEffect, useRef, useState } from "react";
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
  needsSecondAdmin,
  resetToTestData,
} from "../usecases/data-management";
import {
  confirmBySecondAdmin,
  type SecondAdminConfirmation,
} from "../usecases/auth";
import { downloadText } from "./download";
import { focusInView, proceedMark } from "./focus-in-view";
import { StatusMessage, useStatusMessage } from "./StatusMessage";
import { AutoLogoutForm } from "./AutoLogoutForm";
import { percentOf } from "./storage-notice";
import type { AppState } from "./useAppState";

type Props = Readonly<{
  state: AppState;
  user: Employee;
  onError: (message: string | undefined) => void;
  storageUsage: () => number | undefined;
}>;

/**
 * 消す、置き換える操作の前の確かめ。window.confirm はブラウザや自動操作で黙って
 * 取り消されることがあり、押しても何も起きないように見えたため、画面の中で確かめる。
 * 不具合 D-022
 */
type Pending =
  | Readonly<{ kind: "import"; file: File }>
  | Readonly<{ kind: "reset" }>
  | Readonly<{ kind: "clear" }>;

export function DataPanel({ state, user, onError, storageUsage }: Props) {
  const [pending, setPending] = useState<Pending>();
  // 確かめは節の最後に出るので、欄に位置を移し、画面の外でも気づけるようにする。AC-K59
  // 押した所に進めるボタンを来させない。Enter を続けて押しても進まないよう、位置はボタンでなく欄に置く。不具合 D-113
  const confirmRef = useRef<HTMLDivElement>(null);
  const proceedRef = useRef<HTMLButtonElement>(null);
  useEffect(
    () =>
      pending === undefined
        ? undefined
        : focusInView(confirmRef.current, proceedRef.current),
    [pending],
  );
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

  const chooseJson = (input: HTMLInputElement) => {
    const file = input.files?.[0];
    // 同じファイルを選び直しても読み込めるよう、選んだファイルを外す
    input.value = "";
    if (file) setPending({ kind: "import", file });
  };

  // 自社のデータで、ほかのシステム管理者がいる時は、置き換えの前にその人の確かめを求める。要件 K-30、AC-K65
  const [confirmerId, setConfirmerId] = useState("");
  const [confirmerPassword, setConfirmerPassword] = useState("");
  const secondAdminNeeded = needsSecondAdmin(state.dependencies, user.id);

  const importJson = async (file: File) => {
    const json = await file.text();
    let confirmation: SecondAdminConfirmation | undefined;
    if (secondAdminNeeded) {
      const id = confirmerId;
      const password = confirmerPassword;
      setConfirmerPassword("");
      const denied = await state.runAsync(async () => {
        confirmation = await confirmBySecondAdmin(
          state.dependencies,
          user.id,
          id,
          password,
        );
      });
      if (denied !== undefined) {
        onError(denied);
        return;
      }
    }
    const failure = state.run(() =>
      importData(state.dependencies, state.store, user.id, json, confirmation),
    );
    onError(failure);
    setStatus(
      failure === undefined ? `「${file.name}」を読み込みました。` : undefined,
    );
  };

  const resetData = async () => {
    const failure = await state.runAsync(() =>
      resetToTestData(state.dependencies, state.store, user.id),
    );
    onError(failure);
    setStatus(
      failure === undefined ? "試しのデータに置き換えました。" : undefined,
    );
  };

  const clearData = () => {
    // 消すとこの人もいなくなり、ログインの画面の「はじめに」へ戻る。AC-K35
    onError(
      state.run(() =>
        clearForOwnCompany(state.dependencies, state.store, user.id),
      ),
    );
  };

  const proceed = () => {
    const current = pending;
    setPending(undefined);
    if (current?.kind === "import") void importJson(current.file);
    if (current?.kind === "reset") void resetData();
    if (current?.kind === "clear") clearData();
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
          onChange={(event) => chooseJson(event.currentTarget)}
        />
      </label>
      {isDemoData(state.dependencies) ? (
        <>
          <h3>試しのデータに戻す</h3>
          <p>受け入れの確認や検証を、同じ状態から始め直す時に使います。</p>
          <button type="button" onClick={() => setPending({ kind: "reset" })}>
            試しのデータで置き換える
          </button>
          <h3>自社で始め直す</h3>
          <p>
            試しのデータで試した後に、自社の会社と管理者を登録して使い始める時に使います。監査ログのほかのデータを消すので、先に書き出してください。
          </p>
          <button type="button" onClick={() => setPending({ kind: "clear" })}>
            データを消して自社で始める
          </button>
        </>
      ) : (
        <p className="hint">{ownRecordsKeptMessage}</p>
      )}
      <AutoLogoutForm
        state={state}
        user={user}
        onError={onError}
        onDone={setStatus}
      />
      {pending && (
        <div role="alert" ref={confirmRef} tabIndex={-1}>
          <p>{pendingMessage(pending)}</p>
          {pending.kind === "import" && secondAdminNeeded && (
            <fieldset>
              <legend>ほかのシステム管理者の確かめ</legend>
              <p className="hint">
                自社のデータを丸ごと置き換えるので、あなたのほかのシステム管理者に、その人の番号とパスワードを入れてもらいます。確かめた人は監査ログに残ります。
              </p>
              <label>
                ほかのシステム管理者の従業員番号
                <input
                  value={confirmerId}
                  autoComplete="off"
                  onChange={(event) => setConfirmerId(event.target.value)}
                />
              </label>
              <label>
                ほかのシステム管理者のパスワード
                <input
                  type="password"
                  value={confirmerPassword}
                  autoComplete="off"
                  onChange={(event) => setConfirmerPassword(event.target.value)}
                />
              </label>
            </fieldset>
          )}
          <div className="buttons">
            <button
              type="button"
              ref={proceedRef}
              onClick={proceed}
              {...proceedMark}
            >
              {proceedLabel[pending.kind]}
            </button>
            <button type="button" onClick={() => setPending(undefined)}>
              やめる
            </button>
          </div>
        </div>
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

const proceedLabel = {
  import: "読み込んで置き換える",
  reset: "試しのデータに置き換える",
  // 元のボタン「データを消して自社で始める」の一部にならない文言にする。読み上げで区別でき、E2E の部分一致にも当たらない
  clear: "すべて消して始める",
} as const;

function pendingMessage(pending: Pending) {
  if (pending.kind === "import")
    return `「${pending.file.name}」で今のデータを置き換えます。監査ログは消さずに残します。よろしいですか。`;
  if (pending.kind === "reset")
    return "今のデータを消し、試しのデータに置き換えます。監査ログは消さずに残します。よろしいですか。";
  return "監査ログのほかのデータをすべて消し、ログアウトします。この後、会社と最初の管理者を登録し直します。消す前に書き出しましたか。よろしいですか。";
}
