# 業務要件

基盤を選ぶ前に詰める、勤怠管理の業務要件です。
状態は**確定**です。
一般的な国内の中小企業を想定した案を、オーナーの回答で確定させました。
根拠は[0020](../records/decisions/0020-provisional-business-requirements.md)と[0045](../records/decisions/0045-business-requirements-answers.md)です。
画面、受け入れ基準、試しのデータは、AIの判断による暫定案です。

## 目次

- [前提](#前提)
- [製品コンセプト](product-concept.md)（暫定）
- [利用者像と課題](personas.md)
- [業務フロー](business-flow.md)
- [業務要件の一覧](requirements-list.md)
- [年末リリースの範囲](release-scope.md)
- [機能の評価方法と優先順位](feature-priority.md)
- [画面と操作の流れ](screens.md)
- [受け入れ基準とテスト観点](acceptance-criteria.md)
- [試しのデータ](test-data.md)
- [オーナーへの質問](questions.md)

## 前提

- **対象**：従業員1000名以下の国内の中小企業。根拠は[0005](../records/decisions/0005-product-scope.md)
- **働き方**：固定時間、シフト、フレックス、裁量労働、管理監督者、テレワーク、直行直帰、短時間勤務
- **利用者**：従業員、上長、人事・労務担当、経営者、監査担当。人物と課題は[利用者像と課題](personas.md)
- **給与計算**：別の給与計算ソフトで行い、勤怠の集計結果を受け渡す
- **法令の確認**：厚生労働省の資料で確認した点と、未確認の点を分けて書く
