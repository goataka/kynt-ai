---
paths:
  - "docs/records/decisions/**"
  - ".github/CODEOWNERS"
---

# 承認のPRの出し方

オーナーの承認を求めるPRを出す時だけ読む、細かい決まりです。承認の対象のフォルダとファイル（上の paths）を触る時は、Claude Code が自動で読み込みます。読み込まれない環境でも読めるよう、Agent.md からもリンクしています。何が承認に当たるか（決裁基準の3つ）、基準の変更に承認が要ること、承認のPRに他を混ぜないこと、承認できる人と対象は、[統制の決まりの「承認とマージ」](https://github.com/goataka/kynt-ai-team/blob/main/docs/governance.md#承認とマージ)にあります。

次の決まりは、2026-12-26 に Agent.md から文を変えずに移しました（変えたのはリンクの相対の位置だけ）。場所を移しただけで、承認の仕組みは変えていません。出どころは、マネージャーの決定（2026-12-26 13:00）です。

0055 からの意思決定の記録は、[kynt-ai-team](https://github.com/goataka/kynt-ai-team/tree/main/docs/records/decisions) に置きます。承認のPRもそちらで出します。決まりは同じです。このリポジトリのフォルダには足しません（試験で止まります）。

## 決まり

- 記録：意思決定の記録の承認欄に、承認者と承認PRを書く。承認日時はマージ後に作業記録へ転記する
- 承認の方法：AIのPRはマシンアカウント goabot の名義で作り、オーナーの goataka がPR画面でApproveする。根拠は[0029](../../docs/records/decisions/0029-approve-on-pr.md)
- 未決を残さない：承認を依頼するPRに未決の項目を残さない。依頼の前に、未決が残っていないことを確かめる。根拠は[0032](../../docs/records/decisions/0032-no-pending-in-approval-request.md)
- 記録だけにする：承認を依頼するPRは意思決定の記録だけにする。README、LICENSE、設計書などの修正は、マージ後にAIが別のPRで行い、AIの判断でマージする。根拠は[0035](../../docs/records/decisions/0035-approval-pr-records-only.md)
- まとめて承認する：承認を受ける記録が複数あるときは、1つのPRにまとめ、オーナーが1回で承認できるようにする。承認を受けるものごとにコミットを分け、PRの本文に承認の項目を番号付きで並べる。オーナーの指示（2026-12-13 19:24）
- 参考資料は先に入れる：記録の参考資料は承認の対象ではないため、承認を依頼する前に別のPRで入れ、AIの判断でマージする。根拠は[0044](../../docs/records/decisions/0044-slim-decision-records.md)
