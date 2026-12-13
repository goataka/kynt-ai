import type { CollectionName, CollectionStore } from "../collection-store";
import { createUndoLog } from "../undo-log";

/** テスト用。メモリに置き、ページを閉じると消える */
export function createMemoryStore(): CollectionStore {
  const collections = new Map<CollectionName, readonly unknown[]>();
  const undoLog = createUndoLog<CollectionName, readonly unknown[] | undefined>(
    (name) => collections.get(name),
    (name, items) => {
      if (items === undefined) collections.delete(name);
      else collections.set(name, items);
    },
  );
  return {
    read: <T>(name: CollectionName) =>
      (collections.get(name) ?? []) as readonly T[],
    write: (name, items) => {
      undoLog.beforeWrite(name);
      collections.set(name, [...items]);
    },
    transaction: undoLog.run,
  };
}
