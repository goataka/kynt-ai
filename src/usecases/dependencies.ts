import type { Repositories } from "../data/repositories";

/** 時刻とIDの作り方を外から渡し、テストで決まった値にできるようにする */
export type Dependencies = Readonly<{
  repositories: Repositories;
  now: () => Date;
  createId: () => string;
}>;
