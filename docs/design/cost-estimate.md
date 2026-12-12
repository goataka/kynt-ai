# 費用見積もり

画面を GitHub Pages、データの保存と認証を Supabase にした場合の費用です。
数値は2026年12月12日に各社の公式ページで確認しました。
状態：提案中。根拠は[0022](../records/decisions/0022-first-backend-supabase.md)と[0023](../records/decisions/0023-pages-repository.md)

## 目次

- [結論](#結論)
- [サービスごとの費用](#サービスごとの費用)
- [有料になる場合](#有料になる場合)
- [仮定](#仮定)
- [出典](#出典)

## 結論

- **使っていない時**：月0円から約640円
  - 0円：画面だけを公開用の別リポジトリに置く場合
  - 約640円：今の非公開リポジトリのまま、GitHub Pro にする場合
- **1000名で使う時**：無料枠に収まる見込み。DBの容量は2年から3年で見直す
- **上限を超えそうな時**：発生する前に、経営者・財務部門としてのオーナーに許諾を求める

## サービスごとの費用

| サービス | 使い方 | 費用 |
| --- | --- | --- |
| GitHub Pages | 画面の配信 | 公開リポジトリなら0円。非公開リポジトリなら GitHub Pro の月4ドルが要る |
| GitHub Actions | テストとデプロイ | 無料枠の範囲 |
| Supabase | DBと認証 | 無料プラン。DB 500MB、認証は月5万人まで |

## 有料になる場合

- **GitHub Pro**：月4ドル。1ドル150円から160円の仮定で、月600円から640円
- **Supabase Pro**：月25ドル。月3750円から4000円で、上限を超える
  - 必要になる時：DBが500MBを超える時、自動のバックアップが要る時
  - 判断：契約の前に、経営者・財務部門としてのオーナーの許諾を得る

## 仮定

- 1人1日の書き込みは、打刻4回と監査ログで約10行とした
- DBの容量は1年に約100MBから200MBとした
- 為替は1ドル150円から160円とした
- Supabase の無料プランに支払い方法の登録が要るかは未確認

## 出典

- [GitHub Pages とプラン](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages)
- [GitHub Pro の価格](https://docs.github.com/en/get-started/learning-about-github/faq-about-changes-to-githubs-plans)
- [GitHub Pages の利用制限](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)
- [Supabase の料金](https://supabase.com/pricing)
