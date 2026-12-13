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
  /** 書き込みの処理を実行し、画面を読み直す */
  run: (action: () => void) => string | undefined;
  /** 時間のかかる書き込みの処理を実行し、画面を読み直す */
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
  const run = useCallback((action: () => void) => {
    try {
      action();
      return undefined;
    } catch (error) {
      return toMessage(error);
    } finally {
      setRevision((current) => current + 1);
    }
  }, []);
  const runAsync = useCallback(async (action: () => Promise<void>) => {
    try {
      await action();
      return undefined;
    } catch (error) {
      return toMessage(error);
    } finally {
      setRevision((current) => current + 1);
    }
  }, []);
  return { store, dependencies, revision, run, runAsync };
}
