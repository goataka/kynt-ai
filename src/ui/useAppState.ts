import { useCallback, useMemo, useState } from "react";
import { createCollectionRepositories } from "../data/collection-repositories";
import {
  createLocalStorageStore,
  migrateStorage,
} from "../data/local-storage/local-storage-store";
import type { CollectionStore } from "../data/collection-store";
import type { Dependencies } from "../usecases/dependencies";

export type AppState = Readonly<{
  store: CollectionStore;
  dependencies: Dependencies;
  /** 保存したデータが変わるたびに増える。画面の読み直しに使う */
  revision: number;
  /**
   * 書き込みの処理を実行し、画面を読み直す。失敗した時は理由の文を返す
   * 処理の中の書き込みは1つにまとめ、失敗したら書く前に戻す（容量を超えた時も）。要件 I-01、K-09、受け入れ基準 AC-K03
   */
  run: (action: () => void) => string | undefined;
  /** 時間のかかる書き込みの処理を実行し、画面を読み直す。書き込みのまとめ方は run と同じ */
  runAsync: (action: () => Promise<void>) => Promise<string | undefined>;
}>;

function toMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export function createBrowserStore(): CollectionStore {
  migrateStorage(window.localStorage);
  return createLocalStorageStore(window.localStorage);
}

export function useAppState(store: CollectionStore): AppState {
  const [revision, setRevision] = useState(0);
  const dependencies = useMemo<Dependencies>(
    () => ({
      repositories: createCollectionRepositories(store),
      now: () => new Date(),
      createId: () => crypto.randomUUID(),
    }),
    [store],
  );
  const run = useCallback(
    (action: () => void) => {
      try {
        store.transaction(action);
        return undefined;
      } catch (error) {
        return toMessage(error);
      } finally {
        setRevision((current) => current + 1);
      }
    },
    [store],
  );
  const runAsync = useCallback(
    async (action: () => Promise<void>) => {
      try {
        await store.transaction(action);
        return undefined;
      } catch (error) {
        return toMessage(error);
      } finally {
        setRevision((current) => current + 1);
      }
    },
    [store],
  );
  return { store, dependencies, revision, run, runAsync };
}
