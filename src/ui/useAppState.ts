import { useCallback, useEffect, useMemo, useState } from "react";
import { createCollectionRepositories } from "../data/collection-repositories";
import {
  appLocalStorage,
  isOwnStorageKey,
} from "../data/local-storage/browser-storage";
import {
  createLocalStorageStore,
  migrateStorage,
} from "../data/local-storage/local-storage-store";
import type { CollectionStore } from "../data/collection-store";
import { toBusinessDate } from "../domain/business-date";
import type { Dependencies } from "../usecases/dependencies";
import { fieldsOf } from "../usecases/input-field";

/** 失敗した時の理由の文と、誤りのある入力の項目（複数でも可、無ければ空） */
export type Failure = Readonly<{ message: string; fields: readonly string[] }>;

/** 失敗を受け取る。成功した時は undefined で呼ぶ */
export type OnFailure = (failure: Failure | undefined) => void;

export type AppState = Readonly<{
  store: CollectionStore;
  dependencies: Dependencies;
  /** 保存したデータが変わるたびに増える。画面の読み直しに使う */
  revision: number;
  /** ほかのタブでデータが変わるか、日付が変わるたびに増える。覚えておいた計算の結果を、作り直すかを決めるのに使う */
  externalChanges: number;
  /**
   * 書き込みの処理を実行し、画面を読み直す。失敗した時は理由の文を返す
   * 処理の中の書き込みは1つにまとめ、失敗したら書く前に戻す（容量を超えた時も）。要件 I-01、K-09、受け入れ基準 AC-K03
   * onFailure を渡すと、どの入力の項目の誤りかも受け取れる
   */
  run: (action: () => void, onFailure?: OnFailure) => string | undefined;
  /** 時間のかかる書き込みの処理を実行し、画面を読み直す。書き込みのまとめ方は run と同じ */
  runAsync: (
    action: () => Promise<void>,
    onFailure?: OnFailure,
  ) => Promise<string | undefined>;
}>;

/** ブラウザが出す誤り。英語の文や、コードの名前が入る */
const browserErrors = [
  TypeError,
  RangeError,
  SyntaxError,
  ReferenceError,
  EvalError,
  URIError,
] as const;

/** 思わぬ誤りの時に画面に出す文。英語の文やコードの名前は出さない。要件 K-05 */
export const unexpectedErrorMessage =
  "思わぬ誤りで、この操作はできませんでした。この操作の変更は元に戻しました。画面を開き直して、もう一度試してください。";

function isBrowserError(error: unknown) {
  return (
    browserErrors.some((type) => error instanceof type) ||
    (typeof DOMException !== "undefined" && error instanceof DOMException)
  );
}

/** 誤りを、画面に出す文と入力の項目にする */
export function failureOf(error: unknown): Failure {
  if (!(error instanceof Error) || isBrowserError(error)) {
    // 調べる人のために、元の誤りは開発者向けの表示に残す
    console.error(error);
    return { message: unexpectedErrorMessage, fields: [] };
  }
  return { message: error.message, fields: fieldsOf(error) };
}

export function createBrowserStore(): CollectionStore {
  const storage = appLocalStorage();
  migrateStorage(storage);
  return createLocalStorageStore(storage);
}

/** この版が保存に使うキーか。キーが無い（すべて消した）時も当たる。公開版と確認用の版は、互いの変更では読み直さない */
export function isAppStorageKey(key: string | null) {
  return isOwnStorageKey(key);
}

export function useAppState(store: CollectionStore): AppState {
  const [revision, setRevision] = useState(0);
  // ほかのタブで保存したデータが変わったら、この画面も読み直す。要件 K-15、受け入れ基準 AC-K21
  // revision は増やさない。revision で作り直す入力の欄があり、ほかのタブの変更で、入れている途中の値を消さないため
  const [externalChanges, setExternalChanges] = useState(0);
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (isAppStorageKey(event.key)) setExternalChanges((count) => count + 1);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);
  const dependencies = useMemo<Dependencies>(
    () => ({
      repositories: createCollectionRepositories(store),
      now: () => new Date(),
      createId: () => crypto.randomUUID(),
    }),
    [store],
  );
  // 画面を開いたまま日付が変わったら読み直す。今日の打刻や押せるボタンが前の日のまま残らないようにする。要件 K-16、受け入れ基準 AC-K22
  // 1分ごとに日付を確かめ、タブに戻った時とウィンドウを選んだ時にも確かめる。裏のタブでは1分ごとの確かめが遅れるため
  useEffect(() => {
    let shownDate = toBusinessDate(dependencies.now());
    const redrawIfNewDay = () => {
      const today = toBusinessDate(dependencies.now());
      if (today === shownDate) return;
      shownDate = today;
      setExternalChanges((count) => count + 1);
    };
    const timer = window.setInterval(redrawIfNewDay, 60_000);
    document.addEventListener("visibilitychange", redrawIfNewDay);
    window.addEventListener("focus", redrawIfNewDay);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", redrawIfNewDay);
      window.removeEventListener("focus", redrawIfNewDay);
    };
  }, [dependencies]);
  const run = useCallback(
    (action: () => void, onFailure?: OnFailure) => {
      try {
        store.transaction(action);
        onFailure?.(undefined);
        return undefined;
      } catch (error) {
        const failure = failureOf(error);
        onFailure?.(failure);
        return failure.message;
      } finally {
        setRevision((current) => current + 1);
      }
    },
    [store],
  );
  const runAsync = useCallback(
    async (action: () => Promise<void>, onFailure?: OnFailure) => {
      try {
        await store.transaction(action);
        onFailure?.(undefined);
        return undefined;
      } catch (error) {
        const failure = failureOf(error);
        onFailure?.(failure);
        return failure.message;
      } finally {
        setRevision((current) => current + 1);
      }
    },
    [store],
  );
  return { store, dependencies, revision, externalChanges, run, runAsync };
}
