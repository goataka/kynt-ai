import { storageWarningRatio } from "../data/local-storage/storage-usage";
import type { Employee } from "../domain/employee";

/** 使っている割合を、切り上げない整数の百分率にする */
export const percentOf = (ratio: number) => Math.floor(ratio * 100);

/**
 * システム管理者に、保存の容量が満ちる前に知らせる。AC-K19
 * 8割を超えたら出す。いっぱいになると打刻や申請を保存できなくなるため、その前に書き出して空けてもらう
 */
export function storageWarningFor(
  user: Employee,
  ratio: number | undefined,
): string | undefined {
  if (!user.roles.includes("admin")) return undefined;
  if (ratio === undefined || ratio < storageWarningRatio) return undefined;
  return `ブラウザの保存の容量の約${percentOf(ratio)}%を使っています。いっぱいになると、打刻や申請を保存できなくなります。データ管理でJSONを書き出してから、運用の手引きの「容量が満ちた時」の手順で古いデータを消してください。`;
}
