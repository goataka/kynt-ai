/**
 * ログインの前に出す入口。初めて来た人に、何の製品で、誰のどんな困りごとを解くか、
 * AIが運用し自社に合わせて変えるとはどういうことか、どう始めるかを伝える
 * 利用者：初めて開いた経営者、人事・労務、監査。何の画面で、自社で使う理由があるかが分からない
 * 出どころ：オーナーの指示（2026-12-13 13:35、13:37、2026-12-14 08:38）、製品コンセプト 案5
 */
import { testPassword } from "../demo/test-data";

const testAccounts = [
  { id: "E004", role: "従業員", see: "打刻、勤務表、申請" },
  { id: "E003", role: "上長", see: "承認、部下の36協定" },
  { id: "E002", role: "人事・労務", see: "締めと出力、従業員" },
  { id: "E010", role: "監査", see: "監査ログ" },
  { id: "E001", role: "システム管理者", see: "データ管理、パスワード" },
] as const;

const problems = [
  {
    role: "経営者",
    problem: "36協定の上限や年5日の年休の取得漏れに、起きるまで気づけない",
    answer: "上限に近づいた時と、年5日に届かない時に知らせます",
  },
  {
    role: "人事・労務",
    problem: "月末の集計が手作業で、自社のルールが設定で表せない",
    answer:
      "1分単位で計算して3段階で締めます。表せないルールは、要望として伝えればAIが製品を変えます",
  },
  {
    role: "監査",
    problem: "誰が、何を、なぜ変えたかをたどれない",
    answer:
      "勤怠の修正も製品の変更も、理由と根拠の条項と承認とともに記録に残します",
  },
] as const;

const base = import.meta.env.BASE_URL;
const discussions = "https://github.com/goataka/kynt-ai/discussions";

/** ログインの前の画面の上に出す。ログインの後には出さない */
export function WelcomePanel() {
  return (
    <section className="welcome" aria-labelledby="welcome-heading">
      <p className="welcome-eyebrow">
        従業員31名から1000名の会社のための勤怠管理
      </p>
      <h2 id="welcome-heading" className="welcome-lead">
        AIが運用し、自社に合わせて変えてくれる勤怠管理です
      </h2>
      <p>
        打刻、申請と承認、36協定の見張り、年次有給休暇、月の締め、給与向けのCSVまでを1つにまとめています。法改正への対応や、設定では表せないルール、使っていて困ったことは、伝えればAIが引き受けて製品を変えます。
      </p>
      <p className="entry-links">
        <a className="entry-link entry-link-main" href="#sign-in">
          ログインする
        </a>
        <a className="entry-link" href={`${base}about/`}>
          kynt-ai のくわしい紹介
        </a>
      </p>

      <h3>こんな困りごとを解きます</h3>
      <ul className="benefits">
        {problems.map((item) => (
          <li key={item.role}>
            <strong>
              {item.role}
              <span className="sr-only">：</span>
            </strong>
            {item.problem}。
            <span className="benefit-answer">{item.answer}。</span>
          </li>
        ))}
      </ul>

      <h3>AIに任せる流れ</h3>
      <ol className="flow">
        <li>
          <strong>伝える：</strong>
          困りごとや要望を、
          <a href={discussions}>Discussions</a>
          に書きます
        </li>
        <li>
          <strong>AIが変える：</strong>
          順位を付けて作り、確かめてから公開します。法改正への対応は、伝えなくても続けます
        </li>
        <li>
          <strong>記録で確かめる：</strong>
          何をなぜ変えたかを、
          <a href={`${base}about/releases/`}>
            できるようになったこと（リリース情報）
          </a>
          と変更の記録で見られます
        </li>
      </ol>
      <p className="hint">
        今は、みなさんの声で1つの製品を変えています。自社のルールを設定にすること、会社ごとに分けて変えること、サーバーで動かすことは、これから足す形です。
      </p>

      <h3>始め方</h3>
      <ol className="flow">
        <li>
          初めて開いた時に出る「はじめに」で、最初のシステム管理者を作ります
        </li>
        <li>従業員のタブで、従業員と働き方を登録します</li>
        <li>従業員が自分の番号でログインし、打刻を始めます</li>
      </ol>

      <details className="try-accounts">
        <summary>試しのデータで試す</summary>
        <p>
          「試しのデータを読み込む」を押してから、下の番号と、全員共通のパスワード「
          <code>{testPassword}</code>
          」でログインします。役割を替えるときは、ログアウトして別の番号で入り直します。手順は
          <a href={`${base}about/#guide`}>役割ごとに5分で試す</a>
          にあります。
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
