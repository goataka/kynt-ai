# 作業記録

- 書き方：[記録のREADME](README.md#作業記録)
- 時刻：日本時間

## 2026-12-12

- 19:36 AI、プロダクトマネージャー：要件定義書のたたき台 第1版を作成。5つの役割を別の人が担う誤った前提だったため、19:39のオーナーの指摘で作り直しとした
- 19:52 AI、運用：GitHubリポジトリ goataka/attendance-management を非公開で作成。AIのGitHub権限では作成できなかったため、オーナーのChromeで作成した。根拠は[0004](decisions/0004-new-repository.md)
- 19:52 AI、開発：README、Agent.md、CLAUDE.md の初期ファイルをmainにコミット。成功
- 19:53 AI、運用：マージ方式などのリポジトリ設定を、共通ルールの設定条件に合わせようとした。GitHub APIでは拒否され、Chromeでの変更は自動の安全確認で止められたため、変更していない。オーナーが設定する扱いとした。Wiki無効のみ反映済み
- 19:56 AI、プロダクトマネージャー：要件定義書を第2版に作り直した。仮定3点は未決で、[0009](decisions/0009-single-company.md)、[0010](decisions/0010-cost-limit-interpretation.md)、[0011](decisions/0011-service-selection.md)に記録した。成果物は[claude.ai上の要件定義書](https://claude.ai/artifact/BEg94Rm9bNCHHonWW7x5ZP)
- 20:05 AI、運用：リポジトリ名を tokiroku-by-ai に変更しようとした。GitHub APIで設定の変更として拒否されたため、変更していない。オーナーが変更する扱いとした。根拠は[0007](decisions/0007-product-name.md)
- 20:05 AI、開発：README と Agent.md の製品名をトキロクに更新し、[PR #1](https://github.com/goataka/attendance-management/pull/1) を作成。マージ待ち
- 20:08 AI、開発：監査のための記録の仕組みと、これまでの決定と作業の記録を追加し、[PR #2](https://github.com/goataka/attendance-management/pull/2) を作成。マージ待ち。根拠は[0008](decisions/0008-audit-records.md)
- 20:10 AI、プロダクトマネージャー：PRのマージ判断がAIに移譲されたことを[0012](decisions/0012-pr-merge-delegation.md)に記録し、Agent.md に反映
- 20:11 AI、開発：PR #1 と PR #2 をレビューし、Squash mergeでマージ
- 20:12 オーナー、システム部門：改名とマージ設定の変更を許可。発言は「上記の内容を変えて良いです。」
- 20:13 AI、運用：オーナーのChromeで、Squash mergeのみ許可、Squashのメッセージを Pull request title、ブランチ更新の提案をオン、マージ後のブランチ自動削除をオンに変更。設定画面の値をAPIで読み直して確認した。共通ルールの条件1から6はすべて反映済み
- 20:15 AI、運用：オーナーのChromeで、リポジトリ名を attendance-management から tokiroku-by-ai に変更。成功。根拠は[0007](decisions/0007-product-name.md)
- 20:16 AI、運用：マージ済みの2つのブランチ docs/product-name-tokiroku と docs/audit-records の削除を試した。マージ済みであることは確認したが、GitHub APIでは拒否され、git での削除は自動の安全確認で止められたため、削除していない
- 20:18 AI、プロダクトマネージャー：製品名トキロクの取り消しを[0013](decisions/0013-withdraw-product-name.md)に記録し、0007を置き換えにした。README と Agent.md から製品名を外した。リポジトリ名は tokiroku-by-ai のまま
- 20:50 AI、プロダクトマネージャー：未決の仮定3点を暫定として設計と計画を進めると決め、[0014](decisions/0014-provisional-assumptions.md)に記録。製品名が決まるまでの内部コード名を[0015](decisions/0015-internal-code-name.md)に記録
- 20:52 AI、設計：Cloudflare、GitHub Actions の料金と制限を公式ページで確認し、構成と技術を選定。[アーキテクチャ](../design/architecture.md)、[費用見積もり](../design/cost-estimate.md)、[0016](decisions/0016-architecture.md)に記録。待機時の費用は月0円の見込み。無料プランに支払い方法の登録が要るかは未確認
- 20:53 AI、セキュリティ：年末リリースの認証方式を決め、[0017](decisions/0017-authentication.md)に記録
- 20:55 AI、プロダクトマネージャー：年末リリースまでの[リリース計画](../plan/release-plan.md)と[バックログ](../plan/backlog.md)を作成
- 21:03 オーナー、内部監査：重要な判断をPRのApproveで承認する形を承認。発言は「その形で進めて」
- 21:10 AI、運用：PR #1 から #6 の名義を調べ、すべて goataka だった。オーナーは自分のPRをApproveできないため、選択肢を[0019](decisions/0019-approver-identity.md)にまとめた。ブランチ保護とルールセットは、無料プランの非公開リポジトリでは使えないことをAPIで確認した
- 21:12 AI、プロダクトマネージャー：承認の仕組みの採用を[0018](decisions/0018-approval-by-pr-review.md)に記録し、CODEOWNERS、ひな形の承認欄、Agent.md の承認ルールを追加
