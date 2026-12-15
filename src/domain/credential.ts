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
  /**
   * システム管理者が発行した仮のパスワードの時は true。本人が次のログインで自分のパスワードに変えるまで、ほかの画面を出さない
   * 無い時は本人が決めたパスワード。要件 K-22、受け入れ基準 AC-K34
   */
  mustChange?: boolean | undefined;
}>;
