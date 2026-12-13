import { createCollectionRepositories } from "../collection-repositories";
import { describeRepositoriesContract } from "../contract/repositories-contract";
import { createMemoryStore } from "./memory-store";

describeRepositoriesContract("メモリ", () =>
  createCollectionRepositories(createMemoryStore()),
);
