# エージェントルール

勤怠管理システムのリポジトリで作業するAIは、作業の前にこのファイルを読む。

## 共通ルール

作業内容に応じて、該当する[agent-rules](https://github.com/goataka/agent-rules)のルールを**必ず参照**し、従う。

- **アーキテクチャ**：[アーキテクチャルール](https://github.com/goataka/agent-rules/blob/main/rules/architecture.md)
  - 対象：技術選定、依存関係、品質とリリース
- **コーディング**：[コーディングルール](https://github.com/goataka/agent-rules/blob/main/rules/coding.md)
  - 対象：コードの作成・修正・レビュー
- **Shell**：[Shellルール](https://github.com/goataka/agent-rules/blob/main/rules/shell.md)
  - 対象：シェルスクリプトの作成・修正
- **テスト**：[テストルール](https://github.com/goataka/agent-rules/blob/main/rules/test.md)
  - 対象：テストコードの作成・修正
- **ドキュメント**：[ドキュメントルール](https://github.com/goataka/agent-rules/blob/main/rules/documentation.md)
  - 対象：ドキュメントの作成・修正
- **PR**：[PRルール](https://github.com/goataka/agent-rules/blob/main/rules/pull-request.md)
  - 対象：PRの作成・分割・説明文・マージ
- **自動チェック**：[自動チェックルール](https://github.com/goataka/agent-rules/blob/main/rules/lint.md)
  - 対象：Lint、整形、CIでの自動チェック
- **リポジトリ管理**：[リポジトリ管理ルール](https://github.com/goataka/agent-rules/blob/main/rules/repository.md)
  - 対象：リポジトリの設定条件
- **応答**：[応答ルール](https://github.com/goataka/agent-rules/blob/main/rules/response.md)
  - 対象：ユーザーへの応答
  - 適用：常に適用

## このリポジトリ固有のルール

### 統制の決まり【必ず守る】

- **先に読む**：作業の前に、[統制の決まり](https://github.com/goataka/kynt-ai-team/blob/main/docs/governance.md)を読んで従う。役割、オーナーへの確認、承認とマージ、手順とレビュー、記録、費用の節約の正本。`pnpm install` の後は `node_modules/kynt-ai-team/docs/governance.md` でも読める
- **承認のPR**：オーナーの承認を求めるPRを出す前に、[承認のPRの出し方](.claude/rules/approval-pr.md)も読む

### 機能を作る前に【必ず守る】

- **誰の、どの課題**：機能を作る前に、[利用者像と課題](docs/requirements/personas.md)のどの利用者のどの課題を解くかを決め、要件に書く。書いていないものは開発に入らない
- **課題が無い時**：一覧に無い課題なら、先に一覧に足す。どの課題にも当たらない機能は作らない
- **利用者向けに残す**：誰のどの課題を解くかを、機能リファレンスとリリース情報のページに1から2行で書く。役割ごとの大きな変化は紹介ページにも書く
- **優先順位**：機能の優先順位は、[機能の評価方法](docs/requirements/feature-priority.md)で点数を付けて決める。新しい候補は点数を付けてから表に足す。出どころはオーナーの指示（2026-12-13 22:26）「入れるべき機能に対する評価方法を考えて優先順位は決めるようにしてください。」
- **出どころ**：オーナーの指示（2026-12-13 21:44）「機能を作る時はかならずどのような人がユーザーで、どのような課題を解決したいのか明確にしてから開発に取り組んでください。」「それらの内容はHPや機能説明に簡潔に残すようにしてください。」

### リリース

- **最終判断**：公開の基準14項目がすべてクリアで、作った役とは別のレビューの役が「公開の判定」で「公開してよい」と記録した時だけ公開する。オーナーの承認は待たず、公開した時も見送った時も結果を報告する。公開は `release` からだけにし、開発は main で続け、前に公開した版に戻すだけの切り戻しはAIが行える。手順と、設定が変わるまでの扱いは[リリースの手順](docs/manual/release-procedure.md)、根拠は[0054](docs/records/decisions/0054-release-by-criteria.md)と[0051](docs/records/decisions/0051-release-gate.md)
- **判断材料**：リリースの前に、変更内容、テスト結果、影響範囲をまとめて提示する
- **公開の基準**：判定と報告は推奨ではなく、公開の基準14項目ごとのクリア、未達、確かめられないで示す。確かめられない項目はクリアに数えない。中身は[リリース判断書](docs/release-decision/README.md)。オーナーの指示（2026-12-24 19:26）「判断は曖昧なので、基準をクリアしているかを次からはお願いします。」
- **リリース前の手順**：[リリース前の手順](docs/pre-release.md)の RP-01 から RP-15 を順に通し、版ごとに[実行の記録](docs/records/releases/README.md)を残す。オーナーには RP-14 で版と予定を1回知らせる

### 利用者向けの文書

- **文書**：[リリースノート](docs/release-notes.md)と[機能リファレンス](docs/manual/feature-reference.md)と、利用者向けの[リリース情報のページ](public/about/releases/index.html)（<https://goataka.github.io/kynt-ai/about/releases/>）
- **更新**：画面や機能を足す、変える、外すPRでは、同じPRでこの3つを直す。リリースノートには入った機能と既知の問題を、機能リファレンスには画面ごとの操作と使える権限を、リリース情報のページには誰のどんな困りごとがどう楽になるかを1から2行と、試すときの番号とタブを書き、更新の履歴に1行足す。機能を足した時は、紹介サイトの[機能一覧](public/about/features/index.html)にも項目を足す。版を公開する時と、次の版に大きな変化が入った時は、リリース情報のページの「版ごとの変化」の1から2行を直す。PRの点検項目は [.github/pull_request_template.md](.github/pull_request_template.md)
- **PRごとの追記**：リリースノートの次の版の行と、リリース情報のページの更新の履歴は、[PRごとの追記](docs/changes/README.md)の自分のファイルに書き、リリースの準備で集める。同じ所に行を足して PR が衝突し、再レビューを繰り返していたため。出どころはマネージャーの依頼（2026-12-25 14:04）
- **サイトで完結**：機能や製品の紹介（紹介ページ、リリース情報、使い方のページ、使う画面）は、リポジトリの文書へリンクせず、サイトの中で読めるようにする。読ませたい文書は、サイトのページとして載せる（src/build/manual.ts）。不具合と要望の窓口（Discussions）へのリンクは残してよい。`pnpm lint`（`scripts/check-site-links.mjs`）が見つける。オーナーの指示（2026-12-22 22:46）「機能や製品に関する紹介はリポジトリへリンクせず、サイトで完結するようにしてください。」
- **CIの確認**：リリースノートの「入っている機能」の名前と、リリース情報のページの `data-feature` の名前が食い違うと、`pnpm lint`（`scripts/check-release-info.mjs`）が落ちる
- **書き方**：今の実装と画面を確かめて書く。予定の機能は書かない。リリース情報のページの「検討中」の節だけは、[機能の優先順位](docs/requirements/feature-priority.md)の候補を、決まっていないことを明記して載せてよい
- **出どころ**：オーナーの指摘（2026-12-13 21:38）「リリースノートや機能リファレンスなども作成されていますか？」を受けたAIの判断。リリース情報のページは、オーナーの指示（2026-12-13 22:35）「できる機能は利用者向けのページでリリース情報として逐次反映していってください。利用を促進するためのメッセージや導線なども考慮してください。」

### 開発の手順と品質

- **ユースケース**：画面や流れを変える時は、[ユースケース](docs/requirements/use-cases.md)の行と、E2Eの `@UC-xx` の札を同じPRで直す。影響するユースケースは CI が決めて流す
- **品質の定義**：完成の定義と品質の目標は[品質の定義と守り方](docs/quality/README.md)
- **出どころ**：オーナーの指示（2026-12-15 19:53、19:59、20:01、20:03）

### コミットとPR

- **コミットメッセージ**：`種類: 内容` の形式とし、内容は日本語で書く
  - 例：`docs: 要件定義を追加`
- **PR**：変更はPRで提出し、Squash mergeでマージする
- **PRタイトル**：コミットメッセージと同じ形式にする
- **労働法への準拠**：作るシステムの機能は、日本の労働法と指針などに必ず準拠させる。準拠は定期的に監査される。オーナーの指示（2026-12-13 18:56）
  - 計算、打刻、休暇、36協定、記録、保存に関わる変更は、[法令と機能の対応表](docs/compliance/legal-matrix.md)の行と受け入れ基準を同じPRで直す
  - テストの名前に受け入れ基準の番号を付け、対応表から追えるようにする
  - 確かめ方と結果の残し方は[準拠の確認](docs/compliance/README.md)に従う

### 情報セキュリティ

- **規定**：[情報セキュリティ規定](docs/security/README.md)に従う
- **【必ず守る】個人情報と機密情報を push しない**：申請されても許可されない。オーナーの指示（2026-12-13 21:39）「個人情報、機密情報は新生されれても許可しないので、pushしないようにしてください。」
- **試しのデータ**：架空のものだけにする
- **履歴の確認**：gitleaks が [Leaks](.github/workflows/leaks.yml) で、PRとmainへのpushの分と、毎週は履歴のすべてを確かめる
- **確認**：[チェックリスト](docs/security/checklist.md)で、毎月とリリースの前に確かめる

## 運用

- **適用**：複数のルールに該当する場合は、すべてに従う
- **優先**：このリポジトリ固有のルールを、共通ルールより優先する
