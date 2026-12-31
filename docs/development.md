# 開発の手引き

実証版の画面を開発するための手引きです。
構成の方針は[アーキテクチャ](design/architecture.md)にあります。

## 目次

- [使うもの](#使うもの)
- [コマンド](#コマンド)
- [自動チェック](#自動チェック)
- [CIとデプロイ](#ciとデプロイ)
- [依存の更新](#依存の更新)
- [試しのデータ](#試しのデータ)

## 使うもの

- **実行環境**：Node.js の LTS。版は [.nvmrc](../.nvmrc) にある
- **パッケージ管理**：pnpm。版は [package.json](../package.json) の packageManager にある
- **画面**：React、Vite、TypeScript
- **テスト**：Vitest。テストはテスト対象と同じディレクトリに `*.test.ts` または `*.test.tsx` で置く

## コマンド

- **依存の取得**：人の手元では `pnpm install`。AI の作業場所では、判定を済ませた部品だけを入れる [parts-install.mjs](https://github.com/goataka/kynt-ai-team/blob/main/docs/parts-criteria.md#部品を足す手順) を使う。部品が足りないまま `pnpm run` をすると、入れずに止まる（D-088）
- **開発用の起動**：`pnpm dev`
- **テスト**：`pnpm test`
- **型の確認**：`pnpm typecheck`
- **自動チェック**：`pnpm lint`
- **ビルド**：`pnpm build`
- **確認用の版のビルド**：`pnpm build:preview`。`pnpm build` の後に動かすと `dist/preview` に作る（`pnpm build` は `dist` を空にするため、この順にする）。画面の自動確認（`pnpm e2e`）は、手元で作った時は両方を作ってから動かす

## 自動チェック

- **整形**：prettier。Markdown は対象外とし、markdownlint で確かめる
- **Markdown**：markdownlint。日本語は1文を1行に書くため、行の長さの規則は使わない
- **ワークフロー**：公式の actionlint。[scripts/actionlint.mjs](../scripts/actionlint.mjs) が、台帳の版を1度だけ取り、中身の値が同じ時だけ動かす
- **秘密情報**：secretlint
- **個人情報**：[check-personal-info](https://github.com/goataka/kynt-ai-team/blob/main/scripts/check-personal-info.mjs) が、例示のための名前以外のメールアドレスと電話番号を見つける。見つけた文字列そのものはログに出さない。根拠は[情報セキュリティ規定](security/README.md)
- **コミット前**：husky と lint-staged で、変更したファイルだけを見る。整形（Prettier）と Markdown の機械で直せる書式は、その場で直してコミットに入れる。直せない Markdown の指摘とワークフローの誤りは止め、秘密情報と個人情報も確かめる。クローンや worktree では、先に `pnpm install` しないとこの確かめが動かない
- **決定済みの記録**：意思決定の記録は変更できないため、整形の対象から外す

## CIとデプロイ

- **PRごと**：[CI](../.github/workflows/ci.yml)で、自動チェック、型の確認、テスト、ビルドを行う。確認用の版も作り、確認用として作られていること（帯、置き場所、保存のキー）を [check-preview-build](../scripts/deploy/check-preview-build.mjs) で確かめる
- **先との差を取る確かめ**：CI で、PRで足したファイルを先との共通の祖先からの差で見る確かめは、共通の祖先が要る。リリースPRの先の `release` の先頭は前の版のマージのコミットで、main の履歴に無いため、先を深さ1で取るだけでは共通の祖先が見つからない。CI は共通の祖先が見つかるまで履歴を深く取る。差を取る確かめを足す時は、リリースPRの形（先がマージのコミット）でも試す（D-072）
- **main への push**：CI の `check` を main でも動かす。通ると `request-preview` が、`release` の上の Deploy に確認用の場所の更新を頼む（`release` が無い間は何もしない）
- **公開**：[デプロイ](../.github/workflows/deploy.yml)で、テストとビルドの後に GitHub Pages へ公開する
  - 初回のリリースまで：main へのマージで公開する
  - 初回のリリースの後：`release` ブランチへのリリースPRが、公開の判定を通ってマージされた時だけ公開する。main へのマージは公開されず、開発はそのまま main で続ける。背景は記録 0051（承認済み）の[参考資料](references/0051-release-gate.md)
  - 手順：[リリースの手順](manual/release-procedure.md)。切り戻しは、`release` の上で前に公開した版のSHAを入れて手動で動かす
- **公開の後の確かめ**：[E2E](../.github/workflows/e2e.yml) が、公開した版と同じコミットのテストで公開中の画面を確かめる。公開した版は `version.txt` に書く
- **確認用の場所**：<https://goataka.github.io/kynt-ai/preview/>。main で `check` が通った版を、公開版とは別に出す（NF-13）。動きと守りは[リリースの手順](manual/release-procedure.md#確認用の場所)
  - 作り方：作る時の環境変数 `KYNT_SITE=preview` で、置き場所（`/kynt-ai/preview/`）、保存のキーの接頭辞（`kynt-ai-preview:`）、画面と紹介ページの上の帯を変える。設定は [src/build/site.ts](../src/build/site.ts) と [vite.config.ts](../vite.config.ts)
  - 保存：ブラウザの保存に触れるのは [browser-storage.ts](../src/data/local-storage/browser-storage.ts) だけにする。ほかの場所で `localStorage` と `sessionStorage` を直接使うことと、すべてを消す `clear()` は、[storage-access.test.ts](../src/data/local-storage/storage-access.test.ts) が落とす。保存のキーは接頭辞を除いた名前で扱い、接頭辞はこのモジュールが付ける
  - 確かめ：[e2e/preview.spec.ts](../e2e/preview.spec.ts) が、PR で手元に作った両方の版を同じブラウザで開き、確認用の版が公開版のデータを変えないことを確かめる。公開の後は E2E の `preview-site` が、開けることと版が合うことだけを見る
  - 版の決め方：[scripts/deploy/decide.mjs](../scripts/deploy/decide.mjs)。`release` がある時の動きは、このスクリプトの単体テストで確かめる
- **公開先**：<https://goataka.github.io/kynt-ai/>。トップは製品の紹介（`public/index.html`）、ログインして使う画面は `app/index.html` から作り <https://goataka.github.io/kynt-ai/app/> に出る
- **紹介ページ**：`public/index.html` の静的なページ。ビルドで `dist/index.html` にそのまま入り、トップ <https://goataka.github.io/kynt-ai/> に出る。CSSと画像は `public/about/` に置く。以前の <https://goataka.github.io/kynt-ai/about/> は、`public/about/index.html` が #guide などの位置を保ってトップへ移す。外部のフォント、画像、解析のタグは使わない
- **紹介ページの画面の画像**：`public/about/images/` に置く。試しのデータ（架空の会社と人）だけで撮る。撮る画面、幅、データ、日時は、[e2e/about-screenshots.spec.ts](../e2e/about-screenshots.spec.ts)、[e2e/quick-guide.spec.ts](../e2e/quick-guide.spec.ts)、[e2e/mobile.spec.ts](../e2e/mobile.spec.ts) に固定してある
  - **撮り直す時**：Actions の「[決まった作業](../.github/workflows/routine.yml)」を、作業に「写真」を選んで動かす（`gh api -X POST repos/goataka/kynt-ai/actions/workflows/routine.yml/dispatches -f ref=main -f 'inputs[task]=写真'`）。CI と同じ書体で撮り、今の画面と違う写真だけを、劣化なしの WebP で差し替えた差分を `routine` ブランチに置く。PRのメモに `取り込む：写真` と書いて `pnpm run pr:open` で出し、差し替わった写真だけを見て確かめる。品質を下げた WebP は、文字の縁の色が変わり、今の画面と違う写真として知らせが出る（#612）
  - **違いの知らせ**：載せた写真が今の画面と違うと、E2E が写真ごとに知らせ（色の違う点が1%を超える時か、差し色に近い点が今の画面の4分の1より少ない時。差し色だけを変えた時は後の方で見つける）、リリースPRでは落ちる（[e2e/helpers.ts](../e2e/helpers.ts) の `expectPublishedImageMatches`）。PR のたびに撮り直さなくてよいが、版を出す前に1回撮り直す
  - **共有した時の画像**：`og.png` は手で作ったもので、この仕組みでは撮らない
- **リリース情報のページ**：`public/about/releases/index.html`。リリースノートの「入っている機能」の名前ごとに `data-feature` の項目を置く。食い違うと `pnpm lint:release-info`（`scripts/check-release-info.mjs`）が落ちる
- **使いやすさの自動の確認**：[e2e/accessibility.spec.ts](../e2e/accessibility.spec.ts) で、ログインの前の画面、紹介ページ、リリース情報を axe（`@axe-core/playwright`、MPL-2.0、開発の時だけ使い、公開するものには入らない）で WCAG 2.1 の A と AA に当てて確かめる。明るい配色と暗い配色の両方で見る。キーボードだけで移れることも確かめる
- **役割ごとに5分で試す手順**：紹介ページの `#guide` の手順は、[e2e/quick-guide.spec.ts](../e2e/quick-guide.spec.ts) が書いてあるとおりに通す。手順の文を変えたら、このテストも合わせる。添える画像（`public/about/images/guide-*.webp`）も同じテストで撮る。管理簿の画像は、山本 さくらさんの行の前後だけを切り出す
- **リリース情報の「試すなら」**：[e2e/release-info.spec.ts](../e2e/release-info.spec.ts) が、書いた従業員番号でログインして、書いたタブが出るかを確かめる。「E002 の「勤務形態」のタブ」のように、番号とかぎかっこのタブの名前で書く
- **共有した時の表示**：3ページに OGP（og:title、og:description、og:image など）と twitter:card を付ける。画像は `public/about/images/og.png`（1200×630）で、試しのデータで撮った勤務表の画面から作る。og:image は公開先の絶対の URL を書く
- **検索エンジン**：画面と紹介ページに noindex を付け、検索結果に出ないようにする
- **CSP**：画面と紹介ページに Content Security Policy と referrer の meta を付け、外部への送信と外部の読み込みをブラウザに止めさせる。画面はビルドの時だけ付け（開発用の起動はスクリプトを差し込むため）、設定は [vite.config.ts](../vite.config.ts) にある

## 監視

公開中の画面が動いているかを、毎日自動で確かめます（NF-05）。

- **仕組み**：[監視](../.github/workflows/monitor.yml)が毎日 6:00（日本時間）に <https://goataka.github.io/kynt-ai/> を開き、紹介ページ、ログイン、打刻、申請と承認の流れを Chrome で確かめる。手動でも動かせる
- **知らせ**：落ちると「監視:」で始まる Issue を開く。リポジトリを見ている人に GitHub の知らせが届く。開いたままの時は、続きをコメントで足す。戻ると、戻ったことを書いて閉じる
- **落ちた時にすること**：Issue の実行の結果（monitor-report）で、落ちた画面と画像を見る。GitHub Pages の障害か、公開した版の不具合かを分ける。公開した版の不具合なら、直す PR を出すか、前の版に戻す（[切り戻し](manual/release-procedure.md#切り戻し)）
- **費用**：公開リポジトリの GitHub Actions は無料
- **止まる時**：GitHub は、リポジトリに60日動きが無いと、定期の実行を止める。止まったら Actions の画面で有効に戻す
- **公開の後の確かめ**：公開した直後は、[E2E](../.github/workflows/e2e.yml)が公開中の画面で全部の流れを確かめる。監視は、その間の日に Pages が落ちていないかを見る
- **確かめる版**：監視も E2E も、公開中の版（`version.txt`）と同じコミットのテストを使う。初回のリリースの後は main と公開中の版が違うため
- **公開の切り替えの時間を測る**：[Downtime probe](../.github/workflows/downtime-probe.yml)を、公開（`release` の上の Deploy、リリースPRのマージ）の直前に手動で動かす。/ と `version.txt` を2秒ごとに15分開き、開けなかった回数と最も長く開けなかった時間、版が変わった時刻を実行の要約に出す。結果はリリースの実行の記録に写す。オーナーの質問（2026-12-15 23:16「ダウンタイムはどれくらいですか？」）を受けて足した

## 続けて押す確かめ

全部の画面のボタンを、同じ所で続けて押しても、確かめを読まずに進んだり、同じ記録が重なったりしないかを、毎週自動で確かめます（不具合 D-091、D-113、D-114）。

- **仕組み**：[続けて押す確かめ](../.github/workflows/repeat-press.yml)が毎週土曜 1:40（日本時間）に、システム管理者、人事・労務、上長の全部のタブを、幅390と1280で開き、ボタンを1つずつ3回押す（`e2e/all-buttons.spec.ts`）。氏名や日付だけが違う行のボタンは、同じ形なので1つだけ押す。手動でも動かせる
- **落ちた時にすること**：実行のログの「2回目から後の押しで、保存した中身が変わる」に、画面とボタンの順が出る。手元で同じ順に押して確かめ、不具合として直す。行うたびに記録を残すのが正しいボタンなら、試験の `repeatable` に、わけとともに足す
- **知らせ**：落ちると、毎朝の状況の要約の「失敗している実行」に出る
- **費用**：公開リポジトリの GitHub Actions は無料

## 依存の更新

- **使ってよい部品か**：[判断基準](https://github.com/goataka/kynt-ai-team/blob/main/docs/parts-criteria.md)で判定する。足す時の手順もそこにある
- **待機日数**：公開から7日経過した版だけを使う。pnpm は [pnpm-workspace.yaml](../pnpm-workspace.yaml)、Dependabot は [dependabot.yml](../.github/dependabot.yml) で設定する
- **kynt-ai-team**：待機日数と Dependabot の対象にしない。自分たちのリポジトリで、レビューを通ったコミットをこちらで選んで固定する（[開発の進め方](https://github.com/goataka/kynt-ai-team/blob/main/docs/process.md#実行の記録と機械の確かめ)）
- **GitHub Actions**：ロックファイルでコミットに固定し、ワークフローには版のタグ（`actions/checkout@v7.0.1`）を書く。`gh actions-lock` がタグとコミットを結び付けて記録する
  - ロックファイル：[.github/workflows/actions.lock](../.github/workflows/actions.lock) に、全部のワークフローのアクションを、中で使うアクションも含めてコミットで固定する。`gh actions-lock`（GitHub の CLI の拡張）が作る。手で直さない
  - 確かめ：[CI](../.github/workflows/ci.yml) の `check` が PR と main で `gh actions-lock --verify` を動かす。合わない時は、直したワークフローとロックファイルを実行のログに出すので、それを入れる。AI の作業環境からは `gh actions-lock` を動かせないため、この形にした
  - 更新：Dependabot の github-actions の更新が、ワークフローとロックファイルを一緒に直す。ワークフローを足した時は、CI の要約のロックファイルを入れる
- **PRごとの確かめ**：`check` が、PRで入る依存のレビュー（[dependency-review-action](https://github.com/actions/dependency-review-action)、深刻度が高いものを止める）と `pnpm audit --audit-level=high` を動かす。全部の深刻度は毎月のセキュリティの確認（SEC-04）で見る。どれも公開リポジトリでは費用がかからない。出どころはオーナーの提案（2026-12-15 23:20）「ちなみに、サプライチェーン対策はされていますか？」「ghaはlockの仕組みができたかと。」

## 試しのデータ

- **設計**：[試しのデータ](requirements/test-data.md)
- **JSON**：`src/demo/test-data.json`。`node scripts/generate-test-data.mjs` で作り直す。手で直さない
- **パスワード**：JSONには入れず、読み込む時に全員へ `kynt-demo` を発行する
- **確かめ**：`src/demo/test-data.test.ts` が、場面ごとに受け入れ基準どおりの計算になるかを確かめる
