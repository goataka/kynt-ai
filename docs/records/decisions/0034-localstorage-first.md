# 0034 当面はブラウザのLocalStorageにデータを保存する

- 日付：2026-12-12
- 状態：決定
- 決定者：オーナー goataka
- 決定者の役割：システム部門
- 提案者：なし。オーナーの指示
- 出どころ：オーナーの指示
- オーナーの指示：2026-12-12 23:26、Supabaseは使わず、当面はLocalStorageを使う
- 承認：不要

## 決定内容

- Supabase は使わない
- 当面は、データを利用者のブラウザの **LocalStorage** に保存する
- データアクセスの層の最初のアダプターは、LocalStorage のアダプターとする
- DBを切り替えられるつくりは保つ。根拠は[0021](0021-github-pages-and-switchable-db.md)
- [0022](0022-first-backend-supabase.md)の提案は、この記録で置き換える

## 理由

- オーナーの指示による
- 外部のサービスのアカウントが要らず、費用は0円のまま

## この決定で変わること

- データは、使ったブラウザの中にだけ残る。ほかの人のブラウザとは共有されない
- 従業員と上長が別のブラウザを使うと、申請と承認がつながらない
- 打刻の時刻は、そのブラウザの時計で決まり、利用者が変えられる
- 監査ログを、利用者が消したり書き換えたりできる
- 5年の保存は守れない。ブラウザのデータを消すと失われる
- 容量はブラウザごとに約5MiBまで
- 年末のリリースの範囲をどうするかは、[オーナーへの質問](../../requirements/questions.md)で確かめる

## 根拠となる会話

- 2026-12-12 23:26 オーナー：「Supabaseは使わず、LocalStorageをしばらくは利用して。」

## 関連

- [0021 画面はGitHub Pagesで運用し、DBは切り替えられるつくりにする](0021-github-pages-and-switchable-db.md)
- [0022 最初に使うデータの保存と認証のサービス](0022-first-backend-supabase.md)
- [アーキテクチャ](../../design/architecture.md)
- [ストレージの容量と削除の条件（MDN）](https://developer.mozilla.org/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria)
