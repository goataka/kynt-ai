import type { CollectionName, CollectionStore } from "../collection-store";

/** テスト用。メモリに置き、ページを閉じると消える */
export function createMemoryStore(): CollectionStore {
  const collections = new Map<CollectionName, readonly unknown[]>();
  return {
    read: <T>(name: CollectionName) =>
      (collections.get(name) ?? []) as readonly T[],
    write: (name, items) => {
      collections.set(name, [...items]);
    },
  };
}
