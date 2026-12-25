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
  /**
   * 人事・労務が発行した仮のパスワードから始まった人の時は true。本人が自分のパスワードに変えても残し、システム管理者が発行し直すと外れる
   * 人事・労務は、この人を従業員のほかの役割、上長、代理承認者にできない。発行したパスワードでなりすまして承認できないようにするため（AC-K75）
   */
  issuedByHr?: true | undefined;
}>;
