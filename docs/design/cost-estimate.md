# 費用見積もり

画面を GitHub Pages、データの保存をブラウザの LocalStorage にした場合の費用です。
数値は2026年12月12日に各社の公式ページで確認しました。
根拠は[0034](../records/decisions/0034-localstorage-first.md)です。

## 目次

- [結論](#結論)
- [サービスごとの費用](#サービスごとの費用)
- [有料になる場合](#有料になる場合)
- [出典](#出典)

## 結論

- **使っていない時も、使っている時も**：月0円
  - 条件：リポジトリを公開にして、GitHub Pages を無料で使う
- **上限を超えそうな時**：発生する前に、経営者・財務部門としてのオーナーに許諾を求める

## サービスごとの費用

| サービス | 使い方 | 費用 |
| --- | --- | --- |
| GitHub Pages | 画面の配信 | 公開リポジトリなら0円。非公開リポジトリなら GitHub Pro の月4ドルが要る |
| GitHub Actions | テストとデプロイ | 無料枠の範囲 |
| LocalStorage | データの保存 | 0円。利用者のブラウザの中に保存する |

## 有料になる場合

- **GitHub Pro**：月4ドル。リポジトリを非公開のまま Pages を使う時だけ要る
- **外部のDB**：LocalStorage から切り替える時に、サービスと費用を比べ直す
  - 候補と無料枠：[データの保存と認証のサービスの比較](backend-comparison.md)
  - 判断：契約の前に、経営者・財務部門としてのオーナーの許諾を得る

## 出典

- [GitHub Pages とプラン](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages)
- [GitHub Pro の価格](https://docs.github.com/en/get-started/learning-about-github/faq-about-changes-to-githubs-plans)
- [GitHub Pages の利用制限](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)
