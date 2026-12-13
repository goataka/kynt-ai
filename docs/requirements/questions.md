# オーナーへの質問

業務要件を確定するための質問です。
どの役割として答えてほしいかを添えています。
質問はプロジェクトのメインのチャットで出し、回答をここに反映します。

## 目次

- [回答を受けた質問](#回答を受けた質問)
- [残っている質問](#残っている質問)
- [決まったこと](#決まったこと)

## 回答を受けた質問

- 2026-12-13 に、16の質問の回答を受けた。ログインだけを変え、ほかは暫定案のとおり確定した。根拠は[0045](../records/decisions/0045-business-requirements-answers.md)
- 質問と確定した内容の一覧は、[参考資料](../references/0045-business-requirements-answers.md)にある
- 打刻の方法、承認の経路、通知、勤務形態、位置情報のような製品の機能と仕様は、今後は製品企画として聞く。根拠は[0046](../records/decisions/0046-product-planning-role.md)

## 残っている質問

### 財務部門として

1. **費用の上限**：上限は「使っていない時に月1000円以下」と読んでよいですか。根拠は[0010](../records/decisions/0010-cost-limit-interpretation.md)
   - 暫定案：よい

## 決まったこと

- **画面とDB**：画面は GitHub Pages で運用し、DBは切り替えられるつくりにする。根拠は[0021](../records/decisions/0021-github-pages-and-switchable-db.md)
- **データの保存**：Supabase は使わず、当面はブラウザの LocalStorage に保存する。根拠は[0034](../records/decisions/0034-localstorage-first.md)
- **年末のリリース**：1つのブラウザで使う実証版とし、別のAIも検証する。根拠は[0037](../records/decisions/0037-year-end-demo-release.md)
- **Claudeの利用料**：費用の上限に含めない。根拠は[0019](../records/decisions/0019-claude-fee-excluded.md)
- **ログイン**：LocalStorage の間も、簡素なログインを作る。根拠は[0045](../records/decisions/0045-business-requirements-answers.md)
- **業務要件**：上の質問の回答のとおり。根拠は[0045](../records/decisions/0045-business-requirements-answers.md)
