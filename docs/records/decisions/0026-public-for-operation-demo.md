# 0026 運用の実証として公開する

- 日付：2026-12-12
- 状態：決定
- 決定者：オーナー goataka
- 決定者の役割：経営者
- 提案者：AI、プロダクトマネージャー
- 出どころ：オーナーの指示。LICENSE の MIT は、AIの提案をオーナーが選んだ
- オーナーの指示：2026-12-12 22:11、運用の実証が目的で、リポジトリを公開したい
- 置き換える記録：[0023](0023-pages-repository.md)。未決だった Pages の形を、この記録で案3 に確定する
- 承認：要
- 承認者：オーナー goataka
- 承認日時：PRのApproveを参照
- 承認PR：このファイルを追加したPR

## 決定内容

- **目的**：このプロジェクトの目的は、AIによる勤怠管理システムの構築と**運用の実証**とする
- **公開**：実証の過程を見せるため、このリポジトリを公開する
- **公開の条件**：古いブランチの削除が済んでから、オーナーが公開の設定に変える
- **LICENSE**：MIT とする。著作権者の表記は goataka。ドキュメントにも同じ条件を適用する
- **履歴の残り**：閉じたPRの参照などに残るメールアドレスは、GitHubサポートに削除を依頼しない。根拠は[0031](0031-no-support-request.md)
- **Pages の形**：[0023](0023-pages-repository.md)の案3、このリポジトリを公開してそこから配信する形に決まる

## 公開で変わること

- **費用0円になるもの**：GitHub Pages、ブランチ保護とルールセット、CODEOWNERSの強制、GitHub Actions の標準ランナー
- **公開されるもの**：意思決定の記録、作業記録、会話の引用、コミット履歴

## 理由

- 運用の実証が目的なので、決定と作業の過程を公開して見せることに価値がある
- 公開すると、Pages と承認の強制を費用0円で使える
- MIT は、実証の成果を他の人が使える形にでき、条件が短く分かりやすい

## 根拠となる会話

- 2026-12-12 22:11 オーナー：「このプロジェクトの目的は運用の実証で、公開したいと考えている。」
- 2026-12-12 23:14 オーナー：「MIT案で。サポートは依頼なしで。」

## 関連

- [0005 製品の範囲](0005-product-scope.md)
- [0023 GitHub Pages を使うためのリポジトリの形](0023-pages-repository.md)
- [0031 GitHubサポートへ削除を依頼しない](0031-no-support-request.md)
- [GitHub Pages とプラン](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages)
- [GitHub Actions の料金](https://docs.github.com/en/billing/concepts/product-billing/github-actions)
