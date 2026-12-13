import { createCollectionRepositories } from "../data/collection-repositories";
import { createMemoryStore } from "../data/memory/memory-store";
import type { Dependencies } from "./dependencies";

/** テスト用。時刻は setNow で進め、IDは連番にする */
export function createTestDependencies(start: string) {
  let current = new Date(start);
  let sequence = 0;
  const store = createMemoryStore();
  const dependencies: Dependencies = {
    repositories: createCollectionRepositories(store),
    now: () => current,
    createId: () => `id-${++sequence}`,
  };
  const setNow = (instant: string) => {
    current = new Date(instant);
  };
  return { dependencies, setNow, store };
}
