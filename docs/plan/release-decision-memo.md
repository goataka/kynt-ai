# リリース判定メモ

**版 0.3.0 のリリース候補 `4259721` で書きました（2026-12-17、2026-12-18 に書き直し）。リリースPRは [#299](https://github.com/goataka/kynt-ai/pull/299)。**
判断の入口は[版 0.3.0 のリリース判断書](../release-decision/0.3.0.md)で、このメモはその詳しい中身です。
このメモは[リリース前の手順](../pre-release.md)の RP-12 です。手順ごとの結果は[版 0.3.0 の実行の記録](../records/releases/0.3.0.md)にあります。
版 0.2.0 の判定メモは[前の版のメモ](https://github.com/goataka/kynt-ai/blob/c463bf01760a5b89d81edbdf0189b4ffe0528e04/docs/plan/release-decision-memo.md)にあります。版 0.1.0 から続く制約は、下に書いたもののほかは変わりません。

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
- **何を**：[実証版 第3版](../release-notes.md#実証版-第3版)（版 0.3.0）。第2版に、2027年からの試しのデータの直し、画面の見た目の見直し、表と言葉の説明の改善を足した版
- **どの版**：`rc/0.3.0` の先頭 `4259721bb421ab87c30822e800d56407e7ffc4e6`。凍結した main の `8f52266` に、版を付け直す PR [#318](https://github.com/goataka/kynt-ai/pull/318) を足したもの
- **判断の方法**：オーナーがリリースPRを PR画面で Approve する。AIがマージすると公開される。差し戻す時は Request changes に理由を書く。手順は[リリースの手順](../manual/release-procedure.md)
- **公開の前に触れる場所**：[確認用の場所](https://goataka.github.io/kynt-ai/preview/app/)。今は公開する版と同じ `4259721` が出ています
- **Discussions**：AIの作業の環境から読めないため、公開の前に、未対応の不具合の報告が無いかを確かめてほしい

## 変更内容

詳細は[リリースノート](../release-notes.md#実証版-第3版)にあります。0.2.0 の後に main に入ったPRは32件です。

- **直したこと**：2027年より後に読み込んでも試しのデータに今の月の勤怠が入る（PR [#290](https://github.com/goataka/kynt-ai/pull/290)、D-014）。「はじめに」と紹介ページの説明を読み込んだ月で書く（PR [#292](https://github.com/goataka/kynt-ai/pull/292)、D-015）
- **見た目**：アプリの画面に見た目の決まりを当て、見た目の質の点検を足した（PR [#285](https://github.com/goataka/kynt-ai/pull/285)、D-013）
- **表**：列の多い表で見出しと氏名を折り返さず、はみ出す時だけ表の枠をキーボードで横に動かせる（PR [#293](https://github.com/goataka/kynt-ai/pull/293)、[#294](https://github.com/goataka/kynt-ai/pull/294)）
- **言葉の説明**：機能リファレンスに勤怠の言葉の説明を足し、紹介ページの試す手順とよくある質問から開ける（PR [#295](https://github.com/goataka/kynt-ai/pull/295)、[#296](https://github.com/goataka/kynt-ai/pull/296)）
- **画面の骨格**：パソコンは左の帯、スマートフォンは下の帯で画面を切り替える。実証版の注意を画面の下の1行にまとめ、版の切り替えを上に置いた（PR [#313](https://github.com/goataka/kynt-ai/pull/313)、[#315](https://github.com/goataka/kynt-ai/pull/315)）
- **試しのデータ**：31人の会社にし、役割か働き方を選んで入れる。フレックスなど働き方ごとの1か月を入れた（PR [#301](https://github.com/goataka/kynt-ai/pull/301)、[#303](https://github.com/goataka/kynt-ai/pull/303)、[#314](https://github.com/goataka/kynt-ai/pull/314)）
- **打刻と勤務表**：打刻の画面に状態と大きなボタンと働いた時間、勤務表の上に今月の合計、手を打つ日の「要確認」。打刻漏れから1回で打刻修正へ（PR [#304](https://github.com/goataka/kynt-ai/pull/304)、[#307](https://github.com/goataka/kynt-ai/pull/307)、[#308](https://github.com/goataka/kynt-ai/pull/308)、[#309](https://github.com/goataka/kynt-ai/pull/309)、[#316](https://github.com/goataka/kynt-ai/pull/316)）
- **知らせと承認と管理**：知らせを1件ずつ出して畳む、承認で今の打刻と比べる、従業員を絞り込む（PR [#305](https://github.com/goataka/kynt-ai/pull/305)、[#309](https://github.com/goataka/kynt-ai/pull/309)、[#310](https://github.com/goataka/kynt-ai/pull/310)、[#311](https://github.com/goataka/kynt-ai/pull/311)）
- **開発の仕組み**：リリース判断書（PR [#286](https://github.com/goataka/kynt-ai/pull/286)）、公開の後の項目を閉じる手順 RP-16（PR [#297](https://github.com/goataka/kynt-ai/pull/297)）、版 0.1.0 の実行名との互換を外す（PR [#289](https://github.com/goataka/kynt-ai/pull/289)）、記録と検証のシナリオ（#282、#284、#288、#291）。画面は変わらない

## テスト結果

| 確かめたこと | 結果 | 根拠 |
| --- | --- | --- |
| 単体テスト | 83ファイル、941件がすべて通る | リリースPRの [check](https://github.com/goataka/kynt-ai/actions/runs/50243658188) |
| 画面の自動確認 | 218件すべて通った | リリースPRの [E2E](https://github.com/goataka/kynt-ai/actions/runs/50243658190) |
| 完成の定義 | 32件のPRのどれも、PRの記録のチェックが通り、別のセッションのレビュー（問題なし）がある | 実行の記録の RP-05 |
| 受け入れの確認 | この版で足した AC-K42 から AC-K58 と、変えた AC-K41 は、どれも番号の付いたテストが通る | 実行の記録の RP-07 |
| 法令の準拠 | 計算、打刻、休暇、36協定、記録、保存の判定は変わっていない。知らせの出し方と打刻修正の進め方で対応表の5行（L-04、L-05、L-12、L-32、L-41）が変わり、どれも満たす | [8回目の確認](../compliance/audits/2026-12-18.md) |
| セキュリティ | 10項目のうち、満たす9、確かめられない1（SEC-08）。依存の脆弱性は0件 | [版 0.3.0 の前の確認](../security/audits/2026-12-17.md) |

## 影響範囲

- **データの場所**：前の版と同じく、利用者のブラウザの LocalStorage だけ
- **保存の形**：`schemaVersion` は3のままで、前の版のデータをそのまま読める
- **試しのデータ**：読み込んだ月に合わせて日付をずらして入れる。すでに読み込んだデータは変わらない
- **公開されるもの**：GitHub Pages の画面、紹介ページ、リリース情報のページ。増えるページは無い

## 既知の問題と制約

- **2から6か月の平均80時間の予告**：上限を超えた後の知らせはあるが、超えそうな時の予告は無い。法令の違反ではなく、機能の候補
- **実際の人の評価**：使いやすさの点数（SUS）と見た目の評価は、AIの点検だけで、実際の人ではまだ取っていない。[リリース計画](release-plan.md#公開の後に残っていること)に載せている
- **そのほか**：[リリースノートの既知の問題と制約](../release-notes.md#既知の問題と制約)と、前の版のメモのとおり

## 費用

月0円の見込みで、前の版から変わりません。上限は使っていない時に月1000円以下です（[0006](../records/decisions/0006-cost-limit.md)）。

## 戻し方

- **戻す先**：版 0.2.0 の `ae8d4bc`。Actions の画面で Deploy を `release` の上で手動で動かし、SHAの欄に入れる。手順は[切り戻し](../manual/release-procedure.md#切り戻し)
- **データ**：保存の形の版が変わらないため、戻してもデータは読める
- **承認**：戻す先は前にオーナーが Approve した版なので要らない。戻した後にオーナーに知らせる

## 公開の後に確かめるもの

| 項目 | 確かめる時 | 元 | 結果 |
| --- | --- | --- | --- |
| Deploy、`version.txt`、画面の版の目印 | マージの直後（RP-15） | [公開の後の確かめ](../manual/release-procedure.md#公開の後の確かめ) | 済み。Deploy（公開版の更新）が `595f22c` で通った（2026-12-18 16:40） |
| 監視の #287 が閉じる | 公開の翌朝の見張り（RP-16） | [実行の記録の見つけたこと](../records/releases/0.3.0.md#見つけたこと) | 済み。2026-12-18 06:07 に閉じた |
