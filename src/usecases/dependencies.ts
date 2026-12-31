import type { Repositories } from "../data/repositories";
import type { Employee } from "../domain/employee";

/** 時刻とIDの作り方を外から渡し、テストで決まった値にできるようにする */
export type Dependencies = Readonly<{
  repositories: Repositories;
  now: () => Date;
  createId: () => string;
  /**
   * 読むだけの一続きの計算の間に、計算した勤務表と打刻の分け方を覚えておく所。rememberingTimesheets で作る
   * 書き込みをまたいで使わない。覚えた後にデータが変わっても、前の計算のままになる
   */
  remembered?: WeakMap<Employee, Map<string, unknown>>;
}>;
