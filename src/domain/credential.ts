import type { EmployeeId } from "./employee";

/**
 * ログインのパスワードの記録。パスワードそのものは残さず、塩を加えたハッシュだけを残す
 * 実証版の制約：LocalStorage に置くため、ブラウザを触れる人には書き換えられる。本当の守りではない
 */
export type Credential = Readonly<{
  /** 従業員の番号と同じ */
  id: EmployeeId;
  salt: string;
  hash: string;
  iterations: number;
  changedAt: string;
}>;
