# 0039 0001〜0034 の出どころ

- 日付：2026-12-12
- 状態：決定
- 決定者：AI
- 決定者の役割：プロダクトマネージャー
- 出どころ：AIの判断。[0036](0036-separate-owner-and-ai-decisions.md)のオーナーの指示を受けて、AIが記録ごとに分けた
- 承認：不要

## 決定内容

- 出どころの欄を設ける前の記録 0001〜0034 について、出どころを記録番号ごとにここにまとめる。元の記録は変えない。根拠は[0038](0038-keep-decided-records-unchanged.md)
- 0026 と 0033 は、この時点でマージされていないため含めない

### オーナーの指示

- [0002](0002-acceptance.md)：2026-12-12 19:46、受け入れ確認はしない。リリース後に使ってフィードバックする
- [0003](0003-release-decision.md)：2026-12-12 19:48、リリースの最終判断は当面オーナーが行い、将来は移譲する
- [0005](0005-product-scope.md)：2026-12-12 19:53、1000名以下の中小企業向けに一般的な勤怠管理を作る
- [0006](0006-cost-limit.md)：2026-12-12 19:53、運用がない時の費用は開発を含め月1000円以下。超えるときは改めて許諾を得る
- [0008](0008-audit-records.md)：2026-12-12 20:05、決めたこととやったことを監査できるよう記録を残す
- [0012](0012-pr-merge-delegation.md)：2026-12-12 20:09、PRはAIの判断でマージしてよい
- [0013](0013-withdraw-product-name.md)：2026-12-12 20:17、既存の製品があるためトキロクを取り消し、別の案を考える
- [0021](0021-github-pages-and-switchable-db.md)：2026-12-12 21:12、画面はGitHub Pagesで運用し、DBは切り替えられるつくりにする
- [0032](0032-no-pending-in-approval-request.md)：2026-12-12 23:15、承認を依頼するPRに未決を残さない
- [0034](0034-localstorage-first.md)：2026-12-12 23:26、Supabaseは使わず、当面はLocalStorageを使う

### AIの提案をオーナーが承認

- [0001](0001-roles.md)
- [0004](0004-new-repository.md)
- [0007](0007-product-name.md)
- [0024](0024-approval-by-pr-review.md)
- [0025](0025-approver-identity.md)：選択肢A を選んだのは[0028](0028-machine-account.md)
- [0027](0027-keep-real-name-in-history.md)
- [0028](0028-machine-account.md)
- [0030](0030-rewrite-machine-account-email.md)
- [0031](0031-no-support-request.md)

### AIの判断

- [0014](0014-provisional-assumptions.md)
- [0015](0015-internal-code-name.md)
- [0016](0016-architecture.md)
- [0017](0017-authentication.md)
- [0020](0020-provisional-business-requirements.md)

### AIの提案で、オーナーの回答を待っていたもの

- [0009](0009-single-company.md)
- [0010](0010-cost-limit-interpretation.md)
- [0011](0011-service-selection.md)
- [0022](0022-first-backend-supabase.md)：オーナーは承認せず、[0034](0034-localstorage-first.md)で置き換え
- [0023](0023-pages-repository.md)

### 要確認

- [0018](0018-architecture-provisional.md)：オーナーの指摘を受けて、AIが基盤の選定を暫定に戻した
- [0019](0019-claude-fee-excluded.md)：AIの質問への回答か、オーナーからの指示か、記録から判断できない
- [0029](0029-approve-on-pr.md)：オーナーのアカウント切り替えを受けて、AIが承認の運用を決めた

## 理由

- 元の記録を変えずに、オーナーの指示とAIの判断を記録ごとに区別できる

## 根拠となる会話

- 2026-12-12 23:34 オーナー：「なお、私の指示による内容と、AI自身で決めた内容は区別して後で監査できるようにしておいてください。」
- 2026-12-12 23:46 オーナー：「過去の決定済みの記録を変更してはダメです。」

## 関連

- [0036 オーナーの指示とAIの判断を区別して記録する](0036-separate-owner-and-ai-decisions.md)
- [0038 決定済みの記録は変更しない](0038-keep-decided-records-unchanged.md)
