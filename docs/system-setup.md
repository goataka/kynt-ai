# システム部門の設定手順

kynt-ai を GitHub に作り直すとき、システム部門（オーナー）が画面で行う設定の一覧です。
AI のマシンアカウント goabot は書き込みの権限だけなので、ここにある設定は変えられません。
状態は 2026-12-14 08:25 に、goabot で読める範囲を API で読み直した結果です。

## 目次

- [決まり](#決まり)
- [作り直す順番](#作り直す順番)
- [1. マシンアカウント](#1-マシンアカウント)
- [2. リポジトリ](#2-リポジトリ)
- [3. General](#3-general)
- [4. 共同作業者](#4-共同作業者)
- [4-2. Actions](#4-2-actions)
- [5. ルールセット](#5-ルールセット)
- [5-2. PRの記録を必須にする](#5-2-prの記録を必須にする)
- [5-3. 公開の判定を必須にする](#5-3-公開の判定を必須にする)
- [6. Pages](#6-pages)
- [7. Advanced Security](#7-advanced-security)
- [8. Discussions のカテゴリ](#8-discussions-のカテゴリ)
- [9. claude.ai の接続](#9-claudeai-の接続)
- [10. 読み直し](#10-読み直し)
- [11. チームのリポジトリ（kynt-ai-team）](#11-チームのリポジトリkynt-ai-team)
- [12. Slack への知らせ](#12-slack-への知らせ)

## 決まり

- **更新**：システム部門に設定を頼むときは、同じ PR でこの手順書の項目を足すか直す。オーナーの指示（2026-12-14 08:24）「システム部門に依頼した内容は再セットアップを想定して、ドキュメントに纏めておいて。」
- **頼み方**：画面の場所、項目、値を書く。コマンドは頼まれたときだけ出す。オーナーの指示（2026-12-13 22:19、22:20）
- **状態の書き方**：済は AI が読み直して確かめたもの。確かめられないは goabot に読む権限が無いもの。未済はまだ設定されていないもの
- **確かめ**：設定の後、AI が読み直して作業記録に残す。確かめられない項目は、オーナーに画面で見てもらう

## 作り直す順番

1. マシンアカウントを用意する
2. リポジトリを非公開で作り、履歴を push する
3. General の設定をする
4. goabot を共同作業者に足し、Actions の設定をする
5. ルールセットを取り込む（`release` のルールセットは、`release` ブランチがある時だけ）
6. Pages の公開元を決める（`release` ブランチがある時は、公開してよいブランチも）
7. Advanced Security を有効にし、その設定を読むトークンを Secret に置く
8. Discussions のカテゴリを作る
9. claude.ai の GitHub の接続を goabot にする
10. AI が読み直して、作業記録に残す
11. 組織と統制を置く kynt-ai-team も使う時は、11の設定をする
12. オーナーへの知らせを Slack に出す時は、12の設定をする

## 1. マシンアカウント

- **アカウントを作る**：GitHub に AI 用のアカウント goabot を作り、オーナーが管理する
  - 理由：AI の PR をオーナーが Approve できるよう、名義を分ける。根拠は[0028](records/decisions/0028-machine-account.md)
  - 状態：済（2026-12-12）
- **メールを非公開にする**：goabot の Settings → Emails →「Keep my email addresses private」：オン
  - 理由：コミットに登録メールアドレスを残さない。根拠は[0030](records/decisions/0030-rewrite-machine-account-email.md)
  - 状態：済（2026-12-12 23:09）

## 2. リポジトリ

- **作る**：<https://github.com/new> で、Owner：goataka、Repository name：kynt-ai、Visibility：Private、README などの初期ファイル：なし
  - 理由：これまでの履歴をそのまま push するため。公開は確かめてから行う
  - 状態：済（2026-12-12 に tokiroku-by-ai として作り、2026-12-13 18:15 に改名）
- **公開にする**：Settings → General → Danger Zone →「Change visibility」：Public
  - 理由：Pages の実証版とソースを費用0円で公開する。根拠は[0026](records/decisions/0026-public-for-operation-demo.md)
  - 条件：公開は決裁基準なので、作り直しでもオーナーが判断する。古いブランチを消し、[Leaks](../.github/workflows/leaks.yml) で履歴のすべてに秘密情報が無いことを確かめてから変える
  - 状態：済（2026-12-13）

## 3. General

場所は Settings → General です。

- **Wikis**：Features の「Wikis」：オフ
  - 理由：文書はリポジトリの docs に置く。共通ルールの[設定条件](https://github.com/goataka/agent-rules/blob/main/rules/repository.md)の1
  - 状態：済
- **Issues**：Features の「Issues」：オン
  - 理由：Issue のテンプレートを置いている。外からの不具合と要望は Discussions で受ける（[PR #166](https://github.com/goataka/kynt-ai/pull/166)）
  - 状態：済
- **Discussions**：Features の「Discussions」：オン
  - 理由：不具合の報告と要望の受け口にする。オーナーの指示（2026-12-14 08:17）
  - 状態：済
- **Issue と PR を作れる人**：Settings → Moderation options → Interaction limits の「Limit to repository collaborators」、期間「6 months」
  - 理由：外部の人の受け口は Discussions にしたので、Issue と PR は開発に使う。外部の人の書き込みでAIに指示を混ぜられる入口と、個人情報を書かれる場所を減らし、外部の人のPRをAIが誤ってマージする入口をなくす。共通ルールの設定条件の2。Features には作れる人を絞る項目が無いため、この設定を使う
  - 期限：6か月で切れる。切れる前に同じ値で設定し直す
  - 状態：済（2026-12-14 21:43 にオーナーが設定した）
- **マージの方式**：Pull Requests の「Allow merge commits」：オフ（初回のリリースからは、下の「リリースPRのマージコミット」のとおりオン）、「Allow squash merging」：オン、「Allow rebase merging」：オフ
  - 理由：履歴を PR ごとに1つのコミットにする。共通ルールの設定条件の3
  - 状態：済
- **リリースPRのマージコミット**：Pull Requests の「Allow merge commits」：オン。Default commit message は既定のまま
  - 理由：`release` へのリリースPRをマージコミットでマージする。スカッシュにすると main と `release` の履歴が分かれ、次のリリースPRで衝突が起きやすい。main は [main のルールセット](../.github/rulesets/main.json)でスカッシュだけのままにする。背景は記録 0051（承認済み）の[参考資料](references/0051-release-gate.md)、手順は[リリースの手順](manual/release-procedure.md#初回のリリースの時の切り替え)
  - 頼む時：初回のリリースの前の日に頼んでよい。main は main のルールセットでスカッシュだけなので、オンにしても main のマージは変わらない
  - 状態：済（2026-12-15 23:26 に読み直して、オンを確かめた）
- **スカッシュのメッセージ**：「Allow squash merging」の Default commit message：Pull request title
  - 理由：コミットの題名を PR の題名とそろえる。共通ルールの設定条件の4
  - 状態：済
- **ブランチの更新の提案**：「Always suggest updating pull request branches」：オン
  - 理由：共通ルールの設定条件の5
  - 状態：済
- **自動マージ**：「Allow auto-merge」：オン
  - 理由：CI が通ったらマージされるようにする。公開リポジトリに当てる共通ルールの設定条件の7
  - 状態：済（2026-12-17 の洗い出しで見つけて頼み、17:01 にオーナーが設定した。以後、main へのPRは、レビューとCIの後に自動マージを使う。`release` へのリリースPRは、版 0.6.0 から自動マージ（マージコミット）を有効にして頼み、オーナーの Approve でマージされる。設定の変更は要らない）
- **ブランチの自動削除**：「Automatically delete head branches」：オン
  - 理由：マージ済みのブランチを残さない。共通ルールの設定条件の6
  - 状態：済

## 4. 共同作業者

- **goabot を足す**：Settings → Collaborators →「Add people」：goabot、Role：Write
  - 理由：AI がブランチと PR を作れて、設定と承認はできないようにする。根拠は[0029](records/decisions/0029-approve-on-pr.md)
  - 状態：済（goabot は write で admin ではない）

## 4-2. Actions

場所は Settings → Actions → General です。

- **フォークのPRのワークフロー**：「Approval for running fork pull request workflows from contributors」：Require approval for all external contributors、「Save」
  - 理由：外部の人のPRでは、そのPRで書き換えたワークフローがそのまま動く。トークンは読み取りだけで秘密は渡らないが、毎回中身を確かめてから動かす。既定は初めての人だけ承認が要る
  - 状態：済（2026-12-14 21:43 にオーナーが設定した）
- **ワークフローの権限**：「Workflow permissions」：contents と packages の読み取りだけ（既定）、「Allow GitHub Actions to create and approve pull requests」：オフ（既定）
  - 理由：ワークフローが書き込んだり、PRを承認したりできないようにする。ワークフローごとの権限は各ファイルでも最小にしている
  - 状態：済（2026-12-14 21:43 にオーナーが設定した）

- **ロックファイルを必須にする**：Settings → Actions → Policies →「New policy」：名前「ロックファイル」、「Require lockfile」：オン、「Target workflows」：All workflows、「Enforcement status」：Active、「Create」
  - 理由：ワークフローで動くアクションを、[.github/workflows/actions.lock](../.github/workflows/actions.lock) に固定したコミットだけにする。中で使うアクションがすり替えられても動かない
  - 頼む時：次の版のリリースPRのマージの後。`release` に actions.lock が入る前に有効にすると、`release` の上の Deploy がロックファイルが無いため断られる
  - 状態：済（2026-12-17 11:03 にメインのチャットで頼み、11:32 にオーナーが設定した。設定の後のPRの CI が、actions.lock に合うアクションで動くことを確かめた）

## 5. ルールセット

- **取り込む**：Settings → Rules → Rulesets →「New ruleset」→「Import a ruleset」：[.github/rulesets/main.json](../.github/rulesets/main.json)
  - 中身：対象は既定のブランチ。削除と強制 push を禁止。PR を必須にし、承認は0件、コードオーナーのレビューは必須、push で古い承認を取り消す、マージはスカッシュだけ。必須のチェックは `check`、`gitleaks`、`e2e`。例外なし
  - 理由：意思決定の記録の承認をオーナーだけにする（[0041](records/decisions/0041-owner-approval-for-decisions-folder.md)、[0042](records/decisions/0042-codeowners-under-owner-approval.md)）。CI が通らないとマージできないようにする（[脅威の洗い出し](security/threat-model.md)）
  - 承認の対象：[.github/CODEOWNERS](../.github/CODEOWNERS) にあり、リポジトリと一緒に戻るので画面の設定は要らない
  - 状態：済（2026-12-13 18:30 に取り込み。必須のチェックは 2026-12-13 の依頼のあとに足された）
- **release のルールセットを取り込む**：Settings → Rules → Rulesets →「New ruleset」→「Import a ruleset」：[.github/rulesets/release.json](../.github/rulesets/release.json)
  - 中身：名前は release-protection。対象は `release` ブランチ。削除と強制 push を禁止。PR を必須にし、承認は0件、push で古い承認を取り消す、マージはマージコミットだけ。コードオーナーのレビューは必須にしない。必須のチェックは `check`、`gitleaks`、`e2e`、`PRの記録`、`公開の判定`。例外なし
  - 理由：公開を、公開の判定を通ったリリースPRだけにする（5-3）。コードオーナーのレビューを必須にしないのは、main と `release` で [CODEOWNERS](../.github/CODEOWNERS) が同じファイルになり、承認の対象が意思決定の記録のフォルダに限られてしまうため。背景は[0051](references/0051-release-gate.md)と[0054](references/0054-release-by-criteria.md)の参考資料
  - 頼む時：AIが `release` を作った直後。取り込むまで `release` は守られていないので、AIは `release` に push しない
  - 状態：済（2026-12-15 23:26 に読み直して、release-protection が有効で、必須のチェックに `PRの記録` があることを確かめた。取り込んだ時の形は承認1件で、`公開の判定` は無い。2026-12-29 20:28 に、5-3 の形に変えた）

## 5-2. PRの記録を必須にする

- **必須のチェックに足す**：Settings → Rules → Rulesets → 既定のブランチのルールセット →「Require status checks to pass」→「Add checks」：`PRの記録` を足す。ほかの必須のチェック `check`、`gitleaks`、`e2e` はそのまま残す
  - 理由：PRごとに、変更の種類に応じた手順の記録と根拠、作った人と別のレビューの記録がそろっていないと、マージできないようにする。確かめは [PRの記録](../.github/workflows/pr-record.yml) が行い、中身は[開発の手順](https://github.com/goataka/kynt-ai-team/blob/main/docs/process.md#実行の記録と機械の確かめ)にある
  - 取り込みのファイル：[.github/rulesets/main.json](../.github/rulesets/main.json) にも `PRの記録` を足してある。作り直す時は5の取り込みで一緒に入る
  - 足した後：AIが、開いているPRすべてで `PRの記録` を一度動かす（ブランチを main に追いつかせる）。必須にする前から開いていたPRは、一度も動いていないとマージできない（[不具合の記録](records/defects.md)の D-001）。ほかのチェックを必須に足す時も同じ
  - 状態：済（2026-12-15 23:26 に読み直して確かめた）

## 5-3. 公開の判定を必須にする

Settings → Rules → Rulesets → `release-protection` で、上から順に変えます。逆にすると、短い間、承認も判定も無しにマージできてしまいます。

1. **必須のチェックに足す**：「Require status checks to pass」→「Add checks」：`公開の判定` を足し、出どころ（source）は GitHub Actions を選んで保存する。`check`、`gitleaks`、`e2e`、`PRの記録` は残す
2. **承認を0件にする**：「Require a pull request before merging」→「Required approvals」：1 → 0
3. **最後の push の承認を外す**：同じ所の「Require approval of the most recent reviewable push」：オン → オフ

- 理由：公開を、オーナーの承認でなく、公開の基準と、作った役とは別のレビューの役の判定で決める（[0054](records/decisions/0054-release-by-criteria.md)）
- 取り込みのファイル：[.github/rulesets/release.json](../.github/rulesets/release.json) は、この3つを変えた後の形にしてある。作り直す時は5の取り込みで一緒に入る
- 頼む時：判定の仕組みが main に入り、リリースPRで動くことを確かめた後
- 済むまで：今までどおり、オーナーがリリースPRを Approve した時だけ公開する
- 戻す時：承認を1件と最後の push の承認のオンに戻してから、`公開の判定` を外す
- 状態：済（2026-12-29 19:55 に 0.10.0 を公開した後に頼み、20:28 にオーナーが設定した。AI が読み直し、承認が0件、最後の push の承認がオフ、`公開の判定` が必須で、中身が取り込みのファイルと同じことを確かめた）

## 6. Pages

- **公開元**：Settings → Pages → Build and deployment の Source：GitHub Actions
  - 理由：main へのマージで [Deploy](../.github/workflows/deploy.yml) が <https://goataka.github.io/kynt-ai/> に公開する。根拠は[0021](records/decisions/0021-github-pages-and-switchable-db.md)、[0023](records/decisions/0023-pages-repository.md)
  - Custom domain：なし
  - 状態：済（2026-12-13 18:30。Pages の設定は通信の設定で読めないため、デプロイの成功で確かめた）
- **公開してよいブランチ**：Settings → Environments → github-pages → Deployment branches and tags：「Selected branches and tags」を選び、「Add deployment branch or tag rule」で Ref type：Branch、Name pattern：`release` を足す。main など、ほかのブランチの規則があれば消す
  - 理由：初回のリリースの後は、[Deploy](../.github/workflows/deploy.yml) が `release` からだけ公開する。環境でも `release` だけにし、main や作業のブランチから手動で動かしても公開できないようにする。手順は[リリースの手順](manual/release-procedure.md#初回のリリースの時の切り替え)
  - 頼む時：AIが `release` を作った直後。変えるまで、`release` からの公開と確認用の更新は環境に断られて失敗する（公開中の版は変わらず、main からも公開しない）。変えた後に、AIが `release` の上で Deploy を動かして公開できることを確かめる
  - 状態：済（2026-12-15 23:34。環境は通信の設定で読めないため、`release` の上の Deploy の成功と、確認用の更新の成功で確かめた）
- **確認用の場所**：設定の追加は要らない。確認用の場所（<https://goataka.github.io/kynt-ai/preview/>）は、公開版と同じ Pages の下に、同じ [Deploy](../.github/workflows/deploy.yml) で出す
  - 公開してよいブランチ：`release` だけのままで動く。`release` がある時は、確認用の更新も `release` の上の Deploy が動かすため
  - Actions の権限：main で `check` が通った時に Deploy を動かす [CI](../.github/workflows/ci.yml) の `request-preview` には、ワークフローの中でそのジョブにだけ `actions: write` を付ける。[4-2. Actions](#4-2-actions) の「Workflow permissions」の既定（読み取りだけ）は変えない
  - 理由：オーナーの指示（2026-12-14 11:36「リリース前でも動作確認したいです。」、12:27「開発の失敗がリリースに影響を与えないように。」）。動きと守りは[リリースの手順](manual/release-procedure.md#確認用の場所)
  - 状態：設定の追加なし

## 7. Advanced Security

場所は Settings → Advanced Security です。どれも公開リポジトリでは無料です。

- **Private vulnerability reporting**：「Enable」
  - 理由：脆弱性を非公開で受け取る。[SECURITY.md](../SECURITY.md) の窓口
  - 状態：済
- **Dependabot alerts**：「Enable」
  - 理由：使っている部品の脆弱性を知る
  - 状態：済（2026-12-14 21:43 にオーナーが設定した）
- **Dependabot security updates**：「Enable」
  - 理由：脆弱性を直す PR を自動で作る。版の更新は [dependabot.yml](../.github/dependabot.yml) にあるので画面の設定は要らない
  - 状態：済（2026-12-14 21:43 にオーナーが設定した）
- **CodeQL analysis**：Code scanning の「Set up」→「Default」→「Enable CodeQL」
  - 理由：コードの脆弱性を PR ごとに調べる
  - 状態：済（2026-12-13 22:20 から PR ごとに動いている）
- **Secret Protection**：「Enable」、その下の「Push protection」：「Enable」
  - 理由：秘密情報の push を GitHub の側でも止める。根拠は[情報セキュリティ規定](security/README.md)
  - 状態：済（2026-12-14 21:43 にオーナーが設定した）

## 8. Discussions のカテゴリ

場所は <https://github.com/goataka/kynt-ai/discussions/categories> です。

- **カテゴリを作る**：「New category」で次の2つを作る。形式はどちらも「Open-ended discussion」
  - 不具合の報告：説明は「実証版や紹介ページが思ったとおりに動かないとき」
  - 要望：説明は「足してほしい機能や使い方」
- **最初からあるカテゴリを消す**：Announcements、General、Ideas、Polls、Q&A、Show and tell を「Delete」で消す
- 理由：受け口を2つに絞り、迷わず投稿できるようにする。オーナーの指示（2026-12-14 08:17）
- 状態：済（2026-12-14 08:20 に依頼し、2026-12-22 20:31 にオーナーが済んでいると答えた。カテゴリは goabot の通信の設定で読めないため、AI は読み直していない）

## 9. claude.ai の接続

- **GitHub の接続**：claude.ai の設定で GitHub の接続を goabot のアカウントにする
  - 理由：AI の操作が goabot の名義になり、書き込みの権限だけに収まる
  - 状態：済（2026-12-12 23:01）
- **Claude の GitHub App**：<https://github.com/apps/claude> を kynt-ai に入れる
  - 理由：claude.ai からリポジトリを読み書きするため
  - 状態：済（AI がリポジトリを使えている）

## 10. 読み直し

- **AI が確かめる**：リポジトリの設定（マージコミットを含む）、ルールセット（main と release）、Private vulnerability reporting、goabot の権限、Pages のデプロイ、CodeQL の動き
- **初回のリリースの後に確かめる**：Pages の公開してよいブランチは、AI が環境の API（deployment-branch-policies）で読み直し、`release` の上で Deploy を手動で動かして公開できることを見る。読めない時は、オーナーに画面で見てもらう。あわせて、main で `check` が通った後に、`release` の上で「Deploy：確認用の更新」が動き、確認用の場所が出ることを見る
- **オーナーに見てもらう**：Issue と PR を作れる人、Actions の設定、Dependabot、Secret Protection、Discussions のカテゴリ。goabot では読めない
- **毎月の確認**：[Security check](../.github/workflows/security-check.yml) がルールセットの有効と、追加のトークンなしで読める Advanced Security の項目（チェックリストの SEC-08。Dependabot の知らせ、コードの検査、脆弱性の非公開の報告）を確かめる。secret scanning と push protection は画面でしか分からないため、オーナーに見てもらう

## 11. チームのリポジトリ（kynt-ai-team）

組織と統制の文書を置く、公開のリポジトリの設定です。分ける理由と順番は[分ける案](references/team-repo-split.md)にあります。

- **goabot を足す**：kynt-ai-team の Settings → Collaborators →「Add people」：goabot、Role：Write。その後、goabot で GitHub にログインし、届いた招待を承諾する
  - 理由：AI がブランチと PR を作れて、設定はできないようにする（4と同じ）
  - 状態：済（2026-12-29 15:51 に頼み、18:31 にオーナーが「設定しました。」と答えた。AI がブランチを push できること、admin ではないことを確かめた）
- **Claude の GitHub App の対象に足す**：goataka の Settings → Applications → Claude →「Configure」→ Repository access：「Only select repositories」なら kynt-ai-team を足して「Save」
  - 理由：claude.ai からリポジトリを読み書きするため（9と同じ）
  - 状態：済（同上）
- **main のルールセットを取り込む**：kynt-ai-team の Settings → Rules → Rulesets →「New ruleset」→「Import a ruleset」：kynt-ai-team の [.github/rulesets/main.json](https://github.com/goataka/kynt-ai-team/blob/main/.github/rulesets/main.json) を手元に保存して選び、「Create」
  - 中身：名前は main-protection、Enforcement status は Active、対象は既定のブランチ、Bypass list は空。「Restrict deletions」と「Block force pushes」：オン。「Require a pull request before merging」：オン、承認は0件、「Dismiss stale pull request approvals when new commits are pushed」：オン、「Require review from Code Owners」：オン、マージは Squash だけ。「Require status checks to pass」：オン、必須のチェックは `check`、`gitleaks`、`PRの記録`（どれも GitHub Actions）
  - 理由：main への変更を、別の会話のレビューと自動の確かめを通ったPRだけにする。この製品の main との違いは、e2e が無いことだけ。オーナーの承認が要るのは、[CODEOWNERS](https://github.com/goataka/kynt-ai-team/blob/main/.github/CODEOWNERS) にある意思決定の記録のフォルダと、CODEOWNERS 自体だけ
  - 頼む時：土台のPRがマージされた後（2026-12-29 18:44 にマージした）。取り込むファイル（main.json）が、それまで main に無いため
  - 状態：済（2026-12-29 20:29 にオーナーが取り込んだ。AI が読み直し、main-protection が有効で、中身が取り込みのファイルと同じことを確かめた）
- **フォークのPRのワークフロー**：kynt-ai-team の Settings → Actions → General →「Approval for running fork pull request workflows from contributors」：Require approval for all external contributors、「Save」
  - 理由：4-2と同じ。公開のリポジトリなので、外部の人のPRで書き換えたワークフローを、中身を見る前に動かさない
  - 頼む時：ルールセットと一緒に
  - 状態：確かめられない（goabot に読む権限が無い）
- **Issue と PR を作れる人**：kynt-ai-team の Settings → Moderation options → Interaction limits の「Limit to repository collaborators」、期間「6 months」
  - 理由：3と同じ。公開のリポジトリなので、外部の人の書き込みで AI に指示を混ぜられる入口を減らす。統制の文書を置くので、この製品と同じ守りにする
  - 期限：6か月で切れる。この製品の分と一緒に設定し直す
  - 頼む時：ルールセットと一緒に
  - 状態：確かめられない（goabot に読む権限が無い）
- **秘密と脆弱性の守り**：kynt-ai-team の Settings → Advanced Security：「Private vulnerability reporting」、「Dependabot alerts」、「Dependabot security updates」、「Secret Protection」とその下の「Push protection」：どれも「Enable」
  - 理由：7と同じ。公開のリポジトリでは無料。記録を多く置くので、秘密の push を GitHub の側でも止める
  - 頼む時：ルールセットと一緒に
  - 状態：「Private vulnerability reporting」は済（2026-12-29 22:05 にオーナーが設定し、AI が読み直してオンを確かめた）。ほかの4つは確かめられない（goabot に読む権限が無い）
- **頼まないもの**：「Allow GitHub Actions to create and approve pull requests」は、オフ（既定）のまま。ロックファイルの必須も要らない（kynt-ai-team のワークフローは、アクションを40文字のコミットで書いている）。Slack の Secret も置かない（知らせはこの製品のワークフローだけが送る）

## 12. Slack への知らせ

着手、公開の判定と結果、日次レポート、部品の判定を、GitHub Actions から Slack に送るための設定です。
出どころは、オーナーの指示（2026-12-29 19:56）「私への通知はGHAを利用して、Slackでも良いです。」です。承認や設定の依頼、質問、問題の報告は、今までどおりメインのチャットで伝えます。

1. **Slack のチャンネルを作る**：Slack で新しいチャンネルを作る。名前：`report`（オーナーが決めた名前。2026-12-29 20:26「チャンネル名はreportにします。」。#general とは別。名前を変えても、知らせは届く）
2. **Slack のアプリを作る**：<https://api.slack.com/apps> →「Create New App」→ 「Pick features」（前の画面では「From scratch」。「Continue」が出たら押す）→ App Name：`kint-ai-report`（オーナーが付けた名前。ほかの名前でもよい）、Pick a workspace：知らせを受けるワークスペース →「Create App」
3. **Webhook を作る**：左の「Incoming Webhooks」→「Activate Incoming Webhooks」：On（機能を選ぶ画面が出た時も、選ぶのは「Incoming Webhooks」だけ。ほかの項目は触らない）→ 下の「Add New Webhook to Workspace」→ 1で作ったチャンネル（非公開なら、自分が入っているもの）を選ぶ →「Authorize」（「許可する」）→「Webhook URLs for Your Workspace」に出た URL の「Copy」
4. **GitHub の環境を作る**：この製品の Settings → Environments →「New environment」→ Name：`slack-notice` →「Configure environment」（知らせのワークフローが先に動いて、もう一覧に `slack-notice` があれば、それを開く）
   - Deployment branches and tags：「Selected branches and tags」→「Add deployment branch or tag rule」→ Ref type：Branch、Name pattern：`main` →「Add rule」
   - Required reviewers、Wait timer：オフのまま
5. **Webhook URL を入れる**：同じ画面の Environment secrets →「Add environment secret」→ Name：`SLACK_WEBHOOK_URL`、Value：3でコピーした URL →「Add secret」

- 理由：Webhook URL を知っている人は、そのチャンネルにだれでも書き込める。リポジトリの Secret に置くと、書き込みのできるブランチで書き換えたワークフローからも読める。`main` だけの環境に置くと、レビューを通って main に入ったワークフローからしか読めない
- 気を付けること：URL は、チャット、Issue、PR、この文書に貼らない。もし貼った時は、Slack の同じ画面で消して作り直す
- Webhook でできること：3で選んだ1つのチャンネルに書き込むことだけ。Slack のメッセージは読めない
- 選ばなかった形：Slack の GitHub アプリの購読（`/github subscribe`）は、Secret が要らないが、送る文を選べず、基準ごとの判定結果や日次レポートを出せない。ボットのトークンは、読む権限まで持てるので使わない
- 仕組み：[Slack への知らせ](../.github/workflows/notice.yml)のワークフローが送る。文は [scripts/notice.mjs](../scripts/notice.mjs) が、記録とPRから作る
- 設定の後の確かめ：環境と Secret は goabot では読めないので、AI が知らせのワークフローを `main` で1回動かし、Slack に届いたのをオーナーに見てもらい、作業記録に残す。届くのを確かめるまで、着手はスレッドにも書く
- 設定が無い間：知らせの仕組みは、送らずに成功で終わる。設定があるのに送れない時は、失敗と分かるようにする。着手は、動かした道具がその場で止まる。ほかの知らせも含め、1日の間に送れなかったものは、朝と夕方の「状況の要約」に「確かめが落ちている」と出る
- 費用：無料の範囲（Slack の Incoming Webhook と、公開リポジトリの Actions）
- 頼む時：5-3 と 11 と一緒に
- 状態：済（2026-12-29 21:59 にオーナーが「設定しました。」と答えた。AI が 22:00 に着手の知らせ（新-82）を1回動かし、`report` に届いたのをマネージャーが Slack で確かめた）
