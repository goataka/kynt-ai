# リリース判定メモ

**版 0.6.0 のリリース候補 `60683d2` で書きました（2026-12-23）。リリースPRは [#432](https://github.com/goataka/kynt-ai/pull/432)。**
判断の入口は[版 0.6.0 のリリース判断書](../release-decision/0.6.0.md)で、このメモはその詳しい中身です。
このメモは[リリース前の手順](../pre-release.md)の RP-12 です。手順ごとの結果は[版 0.6.0 の実行の記録](../records/releases/0.6.0.md)にあります。
版 0.5.0 の判定メモは[前の版のメモ](https://github.com/goataka/kynt-ai/blob/60683d25838b7b61a57fd1b8dcf506f163667d6b/docs/plan/release-decision-memo.md)にあります。版 0.1.0 から続く制約は、下に書いたもののほかは変わりません。

## 目次

- [判断してほしいこと](#判断してほしいこと)
- [変更内容](#変更内容)
- [テスト結果](#テスト結果)
- [影響範囲](#影響範囲)
- [既知の問題と制約](#既知の問題と制約)
- [費用](#費用)
- [戻し方](#戻し方)
- [公開の後に確かめるもの](#公開の後に確かめるもの)

## 判断してほしいこと

- **判断**：本番リリースの可否
- **役割**：経営者として。根拠は[0003](../records/decisions/0003-release-decision.md)
- **何を**：[実証版 第6版](../release-notes.md#実証版-第6版)（版 0.6.0）。承認と権限、店舗や現場の打刻と集計、法令と雇用の管理、守りの機能を足し、第5版にあった不具合を直した版
- **どの版**：`rc/0.6.0` の先頭 `60683d25838b7b61a57fd1b8dcf506f163667d6b`。凍結した main に、版を付ける PR [#430](https://github.com/goataka/kynt-ai/pull/430) とリリースPRの自動マージの手順の PR [#431](https://github.com/goataka/kynt-ai/pull/431) を足したもの
- **判断の方法**：オーナーがリリースPRを PR画面で Approve する。自動マージを有効にしてあるので、Approve と必須のチェックがそろうとマージされ、公開される（オーナーの指示（2026-12-23 21:44）「私の承認でマージできるようにして。」）
- **公開の前に触れる場所**：[確認用の場所](https://goataka.github.io/kynt-ai/preview/app/)
- **Discussions**：AIの作業の環境から読めないため、公開の前に、未対応の不具合の報告が無いかを確かめてほしい

## 変更内容

詳細は[リリースノート](../release-notes.md#実証版-第6版)にあります。0.5.0 の後に main に入ったPRは39件です。

- **承認と権限**：代理申請（PR [#413](https://github.com/goataka/kynt-ai/pull/413)）、代理承認者の期間（PR [#421](https://github.com/goataka/kynt-ai/pull/421)）、まとめて承認（PR [#423](https://github.com/goataka/kynt-ai/pull/423)）、2段の承認（PR [#425](https://github.com/goataka/kynt-ai/pull/425)）、給与の担当の権限（PR [#424](https://github.com/goataka/kynt-ai/pull/424)）、前もって入れる異動（PR [#427](https://github.com/goataka/kynt-ai/pull/427)）
- **店舗や現場の打刻と集計**：中抜け（PR [#426](https://github.com/goataka/kynt-ai/pull/426)）、勤務先の一覧（PR [#429](https://github.com/goataka/kynt-ai/pull/429)）、今日の出勤の状況（PR [#416](https://github.com/goataka/kynt-ai/pull/416)）、遅刻と早退と欠勤（PR [#406](https://github.com/goataka/kynt-ai/pull/406)）、オンコールの待機（PR [#422](https://github.com/goataka/kynt-ai/pull/422)）、シフトを組む時の休息の注意（PR [#410](https://github.com/goataka/kynt-ai/pull/410)）
- **法令と雇用の管理**：年休の計画的付与（PR [#428](https://github.com/goataka/kynt-ai/pull/428)）、副業・兼業の申告（PR [#399](https://github.com/goataka/kynt-ai/pull/399)）、有期契約の満了（PR [#408](https://github.com/goataka/kynt-ai/pull/408)）、社会保険の加入の見込み（PR [#402](https://github.com/goataka/kynt-ai/pull/402)）、裁量労働の健康・福祉確保措置（PR [#417](https://github.com/goataka/kynt-ai/pull/417)）、運転の業務の年の上限（PR [#398](https://github.com/goataka/kynt-ai/pull/398)）、フレックスの総枠までの残り（PR [#409](https://github.com/goataka/kynt-ai/pull/409)）、残業の事前と事後（PR [#403](https://github.com/goataka/kynt-ai/pull/403)）
- **守り**：ログインの一時停止（PR [#405](https://github.com/goataka/kynt-ai/pull/405)）、共用の端末の自動のログアウト（PR [#420](https://github.com/goataka/kynt-ai/pull/420)）、データの置き換えの2人目の確かめ（PR [#411](https://github.com/goataka/kynt-ai/pull/411)）、給与向けのCSVの列の並び（PR [#415](https://github.com/goataka/kynt-ai/pull/415)）
- **不具合の直し**：出勤日の見方の食い違い（PR [#418](https://github.com/goataka/kynt-ai/pull/418)、D-041）、打刻修正で訪問先の名前が消えた（#426、D-042）、シフトの人の休みの日に年休を時季指定できた（#428、D-044）、リリース情報のページの項目のつながり（#427、D-043）、対応表の L-52 の文（#430、D-045）
- **開発の仕組み**：リリースの振り返りの手順と観点リスト（#401）、レビュー待ちの間の並行の着手（#400）、日次レポートを reports ブランチに置く（#395）、main を取り込んだだけのPRのレビューの扱い（#407）、リリース情報の更新の履歴の lint（#404）、対応表の欄の形の lint（#412）、リリースPRの自動マージ（#431）、ほかの記録とテスト（#393、#394、#396、#397、#419）

## テスト結果

| 確かめたこと | 結果 | 根拠 |
| --- | --- | --- |
| 単体テスト | `60683d2` で130ファイル、1413件がすべて通る | リリースPRの [check](https://github.com/goataka/kynt-ai/actions/runs/51340043193) |
| 画面の自動確認 | 249件すべて通った | リリースPRの [E2E](https://github.com/goataka/kynt-ai/actions/runs/51340043245) |
| 完成の定義 | 39件のPRのどれも、PRの記録のチェックが通り、別のセッションのレビュー（問題なし）がある | 実行の記録の RP-05 |
| 受け入れの確認 | この版で足した受け入れ基準は、どれも番号の付いたテストがある（`pnpm lint:compliance` が通る） | 実行の記録の RP-07 |
| 法令の準拠 | 対応表の6行が変わり、L-60 から L-66 の7行が増えた。満たさない行は無い。L-52 の文の古さを見つけて直した（D-045） | [11回目の確認](../compliance/audits/2026-12-23-2.md) |
| セキュリティ | 10項目のうち、満たす9、確かめられない1（SEC-08）。依存の脆弱性は0件 | [版 0.6.0 の前の確認](../security/audits/2026-12-23-2.md) |

## 影響範囲

- **データの場所**：前の版と同じく、利用者のブラウザの LocalStorage だけ
- **保存の形**：`schemaVersion` は3のまま。足した項目（2段の承認の1段目、異動、中抜けの印、計画的付与の印、勤務先の一覧、代理承認者の期間など）は無くても読めるので、前の版のデータをそのまま読める
- **給与向けのCSV**：会社で列の並びと見出しを決められるようになった（#415）。決めていない会社では、オンコールの待機日数の列が最後に増えるほかは変わらない
- **試しのデータ**：版を5に上げた。前の版の試しのデータを使っている人には、読み直しが勧められる
- **公開されるもの**：GitHub Pages の画面、紹介ページ、リリース情報のページ、サイトの中で読むリリースノートと対応表

## 既知の問題と制約

- **週の日数の少ない人の年休の日**：働く曜日を持たないので、計画的付与と時季指定で、働かない曜日に入れても断らない。画面と機能リファレンスに書いた（D-044）
- **時間単位の年休**：まだ入っていない。次の版で入れる（ブランチで作ってある）
- **実際の人の評価**：使いやすさの点数（SUS）は、実際の人ではまだ取っていない。[リリース計画](release-plan.md#公開の後に残っていること)に載せている
- **そのほか**：[リリースノートの既知の問題と制約](../release-notes.md#既知の問題と制約)と、前の版のメモのとおり

## 費用

月0円の見込みで、前の版から変わりません。上限は使っていない時に月1000円以下です（[0006](../records/decisions/0006-cost-limit.md)）。

## 戻し方

- **戻す先**：版 0.5.0 の `dbdb9b6`（中身は `bec4f26`）。Actions の画面で Deploy を `release` の上で手動で動かし、SHAの欄に入れる。手順は[切り戻し](../manual/release-procedure.md#切り戻し)
- **データ**：戻すとデータは読めるが、0.5.0 は2段の承認、給与の担当の権限、異動、中抜けの印、計画的付与の印、勤務先の一覧、代理承認者の期間を知らない。1段目だけ済んだ申請は承認待ちのまま、給与の担当の権限の人は給与向けのCSVを出せず、中抜けは休憩として数えられる。このため、公開の後にこれらが使われた後は、戻さずに 0.6.0 の上で直す
- **承認**：戻す先は前にオーナーが Approve した版なので要らない。戻した後にオーナーに知らせる

## 公開の後に確かめるもの

| 項目 | 確かめる時 | 元 | 結果 |
| --- | --- | --- | --- |
| Deploy、`version.txt`、画面の版の目印 | マージの直後（RP-15） | [公開の後の確かめ](../manual/release-procedure.md#公開の後の確かめ) | まだ |
| IPA「安全なウェブサイトの作り方」に沿った確かめ | 公開の後 | オーナーの指示（2026-12-23 21:21）と言葉（21:22）「リリース後で良いです。」 | まだ |
