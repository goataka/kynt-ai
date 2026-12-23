# リリース判定メモ

**版 0.5.0 のリリース候補 `a530b79` で書き、記録の確かめの直しで `bec4f26` に進めました（2026-12-23）。リリースPRは [#389](https://github.com/goataka/kynt-ai/pull/389)。**
判断の入口は[版 0.5.0 のリリース判断書](../release-decision/0.5.0.md)で、このメモはその詳しい中身です。
このメモは[リリース前の手順](../pre-release.md)の RP-12 です。手順ごとの結果は[版 0.5.0 の実行の記録](../records/releases/0.5.0.md)にあります。
版 0.4.0 の判定メモは[前の版のメモ](https://github.com/goataka/kynt-ai/blob/a530b790a46a91ad247287c42a472b06668af390/docs/plan/release-decision-memo.md)にあります。版 0.1.0 から続く制約は、下に書いたもののほかは変わりません。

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
- **何を**：[実証版 第5版](../release-notes.md#実証版-第5版)（版 0.5.0）。第4版の検証（Muse、2026-12-22）の指摘のうち機能で直せるものを直し、点数の高い法令の機能を足した版
- **どの版**：`rc/0.5.0` の先頭 `bec4f26015d3e99ee2135d69984b03d76a72b7cd`。凍結した main に、版を付ける PR [#387](https://github.com/goataka/kynt-ai/pull/387)、記録の PR [#390](https://github.com/goataka/kynt-ai/pull/390)、記録の確かめの直し PR [#391](https://github.com/goataka/kynt-ai/pull/391)（D-037）を足したもの
- **判断の方法**：オーナーが、先に記録の確かめの直しを `release` に入れるPR [#392](https://github.com/goataka/kynt-ai/pull/392) を、次にリリースPRを PR画面で Approve する。#392 は、リリースPRの記録の確かめが `release` の古いスクリプトで動き、出力の上限で落ちるため（D-037）。AIがマージすると公開される。差し戻す時は Request changes に理由を書く。手順は[リリースの手順](../manual/release-procedure.md)
- **公開の前に触れる場所**：[確認用の場所](https://goataka.github.io/kynt-ai/preview/app/)
- **Discussions**：AIの作業の環境から読めないため、公開の前に、未対応の不具合の報告が無いかを確かめてほしい

## 変更内容

詳細は[リリースノート](../release-notes.md#実証版-第5版)にあります。0.4.0 の後に main に入ったPRは42件です。

- **0.4.0 の検証の指摘**：要確認の印ごとの対処の案内（PR [#365](https://github.com/goataka/kynt-ai/pull/365)）、全員を締めた月だけ給与CSVを出す決まり（PR [#374](https://github.com/goataka/kynt-ai/pull/374)）、記録なしと打刻漏れを分ける（PR [#381](https://github.com/goataka/kynt-ai/pull/381)）、勤務形態の初めの値と監査ログの対象と月の確定の確かめ（PR [#362](https://github.com/goataka/kynt-ai/pull/362)、D-033 から D-035）
- **育児と介護**：子の看護等休暇と介護休暇（PR [#372](https://github.com/goataka/kynt-ai/pull/372)、時間単位は [#384](https://github.com/goataka/kynt-ai/pull/384)）、育児休業、介護休業、休職の期間（PR [#382](https://github.com/goataka/kynt-ai/pull/382)、[#383](https://github.com/goataka/kynt-ai/pull/383)）
- **健康と時間外**：18歳未満の人（PR [#351](https://github.com/goataka/kynt-ai/pull/351)）、医師の面接指導の申出（PR [#371](https://github.com/goataka/kynt-ai/pull/371)）、36協定の有効期間と予告の割合（PR [#367](https://github.com/goataka/kynt-ai/pull/367)、[#376](https://github.com/goataka/kynt-ai/pull/376)）、勤務間インターバル（PR [#375](https://github.com/goataka/kynt-ai/pull/375)）、建設の災害の復旧と復興の特例（PR [#385](https://github.com/goataka/kynt-ai/pull/385)）
- **年休、働き方、給与**：出勤率と付与（PR [#352](https://github.com/goataka/kynt-ai/pull/352)）、時季指定（PR [#353](https://github.com/goataka/kynt-ai/pull/353)）、割増の分の金額（PR [#354](https://github.com/goataka/kynt-ai/pull/354)）、時間の数え方と根拠の条文（PR [#355](https://github.com/goataka/kynt-ai/pull/355)）、1年単位の変形（PR [#356](https://github.com/goataka/kynt-ai/pull/356)）、清算期間3か月のフレックス（PR [#360](https://github.com/goataka/kynt-ai/pull/360)）
- **監査と導入**：ルールの変更の理由と承認（PR [#361](https://github.com/goataka/kynt-ai/pull/361)）、監査ログのつながりの確かめ（PR [#359](https://github.com/goataka/kynt-ai/pull/359)）、修正と違いの多い人の一覧（PR [#379](https://github.com/goataka/kynt-ai/pull/379)）、パソコンの記録との照合（PR [#377](https://github.com/goataka/kynt-ai/pull/377)、[#378](https://github.com/goataka/kynt-ai/pull/378)）、会社のルールの設定ファイル（PR [#380](https://github.com/goataka/kynt-ai/pull/380)）、印刷用の月の勤務表（PR [#366](https://github.com/goataka/kynt-ai/pull/366)）
- **文書と紹介**：トップページにAIが変える時の承認と止め方、料金の比べ方、検証の評価を書いた（PR [#364](https://github.com/goataka/kynt-ai/pull/364)）。紹介をサイトで完結させ、リリースノートと対応表をサイトで読めるようにした（PR [#368](https://github.com/goataka/kynt-ai/pull/368)）
- **開発の仕組み**：番号の重なりの確かめ（#388、D-036）、日次レポートと状況の要約の自動化（#369）、スプリントの区切り（#370）、下書きのPRの記録の待ち（#358、D-032）、検証の扱いと採点の仕方（#363、#373）、ほかの記録と依存（#325、#340、#341、#349、#350、#357）。画面は変わらない

## テスト結果

| 確かめたこと | 結果 | 根拠 |
| --- | --- | --- |
| 単体テスト | `bec4f26` で116ファイル、1223件がすべて通る（`a530b79` では115ファイル、1221件） | リリースPRの [check](https://github.com/goataka/kynt-ai/actions/runs/51194240593)（`bec4f26`） |
| 画面の自動確認 | 248件すべて通った | リリースPRの [E2E](https://github.com/goataka/kynt-ai/actions/runs/51185378983) |
| 完成の定義 | 42件のPRのどれも、PRの記録のチェックが通る。承認のPRの #325 はオーナーの Approve、ほかは別のセッションのレビューがある。#351 のマージの後の訂正は #352 で直した | 実行の記録の RP-05 |
| 受け入れの確認 | この版で足した46の受け入れ基準と、変えた AC-E10、AC-E11 は、どれも番号の付いたテストがある | 実行の記録の RP-07 |
| 法令の準拠 | 対応表の16行が変わり、L-59 が増えた。満たさない行は無い | [10回目の確認](../compliance/audits/2026-12-23.md) |
| セキュリティ | 10項目のうち、満たす9、確かめられない1（SEC-08）。依存の脆弱性は0件 | [版 0.5.0 の前の確認](../security/audits/2026-12-23.md) |

## 影響範囲

- **データの場所**：前の版と同じく、利用者のブラウザの LocalStorage だけ
- **保存の形**：`schemaVersion` は3のまま。足した項目（休業と災害の期間、時間単位の休暇、勤務間インターバル、給与CSVの決まり、予告の割合、ルールの変更の記録など）は無くても読めるので、前の版のデータをそのまま読める
- **給与向けのCSV**：列の並びは変わらない。全員を締めた月だけ出す決まりを選んだ会社では、締めていない月は書き出せなくなる
- **公開されるもの**：GitHub Pages の画面、紹介ページ、リリース情報のページ、サイトの中で読むリリースノートと対応表

## 既知の問題と制約

- **育児と介護**：子の看護等休暇と介護休暇、休業の期間だけ。所定外労働の制限などのほかの制度は範囲の外（L-51、L-55）
- **医師の面接指導**：申出と受け付けた日だけ。実施と結果の記録は範囲の外（L-42）
- **建設の災害の特例**：締めの期間と1日でも重なる月は、月の全部に特例が当たる。運転の業務の印は期間を持たず、全部の月に当たる
- **実際の人の評価**：使いやすさの点数（SUS）は、実際の人ではまだ取っていない。[リリース計画](release-plan.md#公開の後に残っていること)に載せている
- **そのほか**：[リリースノートの既知の問題と制約](../release-notes.md#既知の問題と制約)と、前の版のメモのとおり

## 費用

月0円の見込みで、前の版から変わりません。上限は使っていない時に月1000円以下です（[0006](../records/decisions/0006-cost-limit.md)）。

## 戻し方

- **戻す先**：版 0.4.0 の `9f31a45`。Actions の画面で Deploy を `release` の上で手動で動かし、SHAの欄に入れる。手順は[切り戻し](../manual/release-procedure.md#切り戻し)
- **データ**：戻すとデータは読めるが、0.4.0 は1年単位の変形の勤務形態と時間単位の休暇を知らない。時間単位の休暇は半日として数えられ、休業と災害の期間、勤務間インターバル、給与CSVの決まり、予告の割合も効かなくなる。このため、公開の後にこれらが使われた後は、戻さずに 0.5.0 の上で直す
- **承認**：戻す先は前にオーナーが Approve した版なので要らない。戻した後にオーナーに知らせる

## 公開の後に確かめるもの

| 項目 | 確かめる時 | 元 | 結果 |
| --- | --- | --- | --- |
| Deploy、`version.txt`、画面の版の目印 | マージの直後（RP-15） | [公開の後の確かめ](../manual/release-procedure.md#公開の後の確かめ) | 済み。Deploy（公開版の更新）が `009b5f9` で通り、公開の後の E2E が205件通った（2026-12-23 12:05） |
| 検証の役（Muse）の再検証 | 公開の後（RP-16） | オーナーの指示（2026-12-18） | まだ |
