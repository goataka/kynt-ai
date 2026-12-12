# 0023 GitHub Pages を使うためのリポジトリの形

- 日付：2026-12-12
- 状態：置き換え。[0026](0026-public-for-operation-demo.md)で案3 に決定
- 決定者：オーナー goataka の回答待ち
- 決定者の役割：システム部門、財務部門
- 提案者：AI、設計として
- 出どころ：AIの提案をオーナーが承認。[0026](0026-public-for-operation-demo.md)で案3 に決まった

## 決定内容

- 前提：非公開リポジトリから Pages を使うには、GitHub Pro 以上が要る。GitHub Pro は月4ドル
- 案1：今の非公開リポジトリのまま、オーナーのアカウントを GitHub Pro にする。月600円から640円
- 案2：画面のビルド結果だけを置く公開リポジトリを別に作り、そこから Pages で配信する。0円
  - 必要なもの：公開リポジトリと、デプロイ用の書き込み権限の鍵
- 案3：今のリポジトリを公開にする。0円。意思決定の記録も公開になる
- 提案：案2。費用が0円で、記録と設計は非公開のまま保てるため

## 理由

- どの案でも、Pages で配信した画面は誰でも開ける。非公開で配信できるのは GitHub Enterprise Cloud の組織だけ
- 勤怠のデータは画面には入らず、ログインの先のDBにある

## 根拠となる会話

- 2026-12-12 21:12 オーナー：「WebはGitHub Pagesで運用してください。将来的な拡張として接続DBを切り替えられるようにしたつくりにして。」

## 関連

- [0021 画面はGitHub Pagesで運用し、DBは切り替えられるつくりにする](0021-github-pages-and-switchable-db.md)
- [GitHub Pages とプラン](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages)
