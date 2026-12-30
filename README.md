# kynt-ai

**kynt-ai**（読みは**キンタイ**）は、勤怠管理システムを**AI**が自律的に構築・運用するプロジェクトです。

## 目次

- [目的](#目的)
- [役割分担](#役割分担)
- [進め方](#進め方)
- [関連ドキュメント](#関連ドキュメント)
- [ライセンス](#ライセンス)

## 目的

- 製品名：**kynt-ai**（読みはキンタイ）。根拠は[0033](docs/records/decisions/0033-product-name-kynt-ai.md)
- 対象：**勤怠管理システム**の構築と運用
- 方針：純粋なシステム構築には人間が極力関わらない
- 人間の関わり方：開発チームの外にいる役割に限る

## 役割分担

### 人間が担う役割

- 担当：**オーナー**
- 役割：製品企画、経営者、ユーザー、内部監査、システム部門、財務部門。製品の機能と仕様は製品企画として答える
- リリース判断：公開の基準と、作った役とは別のレビューの役の判定で決め、オーナーに結果を報告する
  - 将来：移譲できる状態になったら、AIから移譲を提案する
- 受け入れ：受け入れ確認は行わない
- フィードバック：リリースされたシステムを使い、フィードバックする

### AIが担う役割

- 担当：**AI**
- 役割：プロダクトマネージャー、設計、開発、テスト、運用、セキュリティ
- テスト：**受け入れ確認**を含む
- 範囲：上記以外にも、開発に必要な役割はすべて担う
- 点検：チームの中の役割ごとに、何をいつ確かめるかを[チーム内の役割と点検](https://github.com/goataka/kynt-ai-team/blob/main/docs/team-roles.md)に決めている
- 品質：品質をどう守っているかと完成の定義は[品質の定義と守り方](docs/quality/README.md)、工程ごとの問題と担当、レビューの分離は[開発の手順](https://github.com/goataka/kynt-ai-team/blob/main/docs/process.md)にある

## 進め方

- 確認：AIがオーナーに確認するときは、**どの役割として**答えてほしいかを書き添える
  - 例：「経営者として、対象の従業員数を教えてください」
- 判断：決裁基準に当たるもののほかは、AIが判断して進める
- 記録：決めたことと、やった作業は、監査できるように[docs/records](docs/records/README.md)に残す

## 関連ドキュメント

- 使い方：[運用の手引き](docs/manual/operations-guide.md)、[機能リファレンス](docs/manual/feature-reference.md)、[リリースノート](docs/release-notes.md)
- トップ（製品の紹介）：<https://goataka.github.io/kynt-ai/>。ログインして使う画面は <https://goataka.github.io/kynt-ai/app/>
- 確認用の場所：<https://goataka.github.io/kynt-ai/preview/>。オーナーがリリースの前に main の最新の版を確かめるための場所で、利用者向けの版とはデータを分けている。プライベートウィンドウで開く（[リリースの手順](docs/manual/release-procedure.md#確認用の場所)）
- AI向けの開発ルール：[Agent.md](Agent.md)
- 意思決定と作業の記録：[docs/records](docs/records/README.md)
- 業務要件：[業務要件](docs/requirements/README.md)、[ユースケース](docs/requirements/use-cases.md)、[オーナーへの質問](docs/requirements/questions.md)
- 設計：[アーキテクチャ](docs/design/architecture.md)、[サービスの比較](docs/design/backend-comparison.md)、[費用見積もり](docs/design/cost-estimate.md)
- 計画：[リリース計画](docs/plan/release-plan.md)、[バックログ](docs/plan/backlog.md)
- 検証：[検証の手引き](docs/verification.md)、[検証のシナリオ](docs/verification-scenarios.md)、[検証の依頼文](docs/verification-request.md)
- 開発：[開発の手引き](docs/development.md)、[システム部門の設定手順](docs/system-setup.md)、[リリース前の手順](docs/pre-release.md)、[リリースの振り返り](https://github.com/goataka/kynt-ai-team/blob/main/docs/release-retrospective.md)、[リリースの手順](docs/manual/release-procedure.md)、[リリース判断書](docs/release-decision/README.md)

## ライセンス

- [MIT License](LICENSE)。根拠は[0026](docs/records/decisions/0026-public-for-operation-demo.md)
