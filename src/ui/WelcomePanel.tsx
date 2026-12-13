/**
 * ログインの前に出す入口。何ができるか、試し方、紹介ページとリリース情報への道を出す
 * 利用者：初めて開いた経営者、人事・総務、社員。何の画面で、どう試せばよいかが分からない
 * 出どころ：オーナーの指示（2026-12-13 13:35、13:37）
 */
import { testPassword } from "../demo/test-data";

const testAccounts = [
  { id: "E004", role: "従業員", see: "打刻、勤務表、申請" },
  { id: "E003", role: "上長", see: "承認、部下の36協定" },
  { id: "E002", role: "人事・労務", see: "締めと出力、従業員" },
  { id: "E010", role: "監査", see: "監査ログ" },
  { id: "E001", role: "システム管理者", see: "データ管理、パスワード" },
] as const;

const base = import.meta.env.BASE_URL;

/** ログインの前の画面の上に出す。ログインの後には出さない */
export function WelcomePanel() {
  return (
    <section className="welcome" aria-labelledby="welcome-heading">
      <h2 id="welcome-heading" className="welcome-lead">
        打刻から36協定の見張り、月の締めまでを、ブラウザだけで試せる勤怠管理です
      </h2>
      <ul className="benefits">
        <li>
          <strong>
            時間を自動で分ける
            <span className="sr-only">：</span>
          </strong>
          残業、深夜、休日の時間を、勤務表が1分単位で計算します
        </li>
        <li>
          <strong>
            法令の上限を見張る
            <span className="sr-only">：</span>
          </strong>
          36協定の上限や、年5日の年次有給休暇の取得を知らせます
        </li>
        <li>
          <strong>
            登録なしで、すぐ試せる
            <span className="sr-only">：</span>
          </strong>
          架空の会社の11人分のデータで、役割を替えて試せます
        </li>
      </ul>
      <p className="entry-links">
        <a className="entry-link" href={`${base}about/`}>
          kynt-ai の紹介と試し方
        </a>
        <a className="entry-link" href={`${base}about/releases/`}>
          できるようになったこと（リリース情報）
        </a>
        <a className="entry-link" href={`${base}about/#guide`}>
          役割ごとに5分で試す
        </a>
      </p>
      <details className="try-accounts" open>
        <summary>試しのアカウント</summary>
        <p>
          初めてのときは「試しのデータを読み込む」を押してから、下の番号と、全員共通のパスワード「
          <code>{testPassword}</code>
          」でログインします。役割を替えるときは、ログアウトして別の番号で入り直します。
        </p>
        <table>
          <caption>役割ごとの番号（人と会社はすべて架空です）</caption>
          <thead>
            <tr>
              <th scope="col">番号</th>
              <th scope="col">役割</th>
              <th scope="col">まず見るところ</th>
            </tr>
          </thead>
          <tbody>
            {testAccounts.map((account) => (
              <tr key={account.id}>
                <th scope="row">
                  <code>{account.id}</code>
                </th>
                <td>{account.role}</td>
                <td>{account.see}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  );
}
