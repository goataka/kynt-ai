# 作業記録

- 書き方：[記録のREADME](README.md#作業記録)
- 時刻：日本時間

## 2026-12-12

- 19:36 AI、プロダクトマネージャー：要件定義書のたたき台 第1版を作成。5つの役割を別の人が担う誤った前提だったため、19:39のオーナーの指摘で作り直しとした
- 19:52 AI、運用：GitHubリポジトリ goataka/attendance-management を非公開で作成。AIのGitHub権限では作成できなかったため、オーナーのChromeで作成した。根拠は[0004](decisions/0004-new-repository.md)
- 19:52 AI、開発：README、Agent.md、CLAUDE.md の初期ファイルをmainにコミット。成功
- 19:53 AI、運用：マージ方式などのリポジトリ設定を、共通ルールの設定条件に合わせようとした。GitHub APIでは拒否され、Chromeでの変更は自動の安全確認で止められたため、変更していない。オーナーが設定する扱いとした。Wiki無効のみ反映済み
- 19:56 AI、プロダクトマネージャー：要件定義書を第2版に作り直した。仮定3点は未決で、[0009](decisions/0009-single-company.md)、[0010](decisions/0010-cost-limit-interpretation.md)、[0011](decisions/0011-service-selection.md)に記録した。成果物はclaude.ai上の非公開の要件定義書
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
- 20:56 AI、開発：設計と開発計画の[PR #5](https://github.com/goataka/tokiroku-by-ai/pull/5)をスカッシュマージ。根拠は[0012](decisions/0012-pr-merge-delegation.md)
- 20:57 AI、プロダクトマネージャー：claude.ai上の要件定義書の製品名を未定に戻し、内部コード名 kintai を書いた
- 21:00 AI、開発：kintai の雛形を作り始めた。21:00のオーナーの指摘で中断し、作りかけはブランチ wip/scaffold に保存した。マージしない
- 21:02 AI、プロダクトマネージャー：構成と認証方式を暫定に戻し、[0018](decisions/0018-architecture-provisional.md)に記録。Cloudflareのアカウント作成の依頼を取り下げた
- 21:02 AI、プロダクトマネージャー：Claudeの利用料を費用の上限に含めないことを[0019](decisions/0019-claude-fee-excluded.md)に記録
- 21:03 AI、プロダクトマネージャー：[業務要件](../requirements/README.md)の暫定案として、業務フロー、要件の一覧、年末リリースの範囲、役割ごとの質問を作成。暫定で進めることを[0020](decisions/0020-provisional-business-requirements.md)に記録
- 21:03 オーナー、内部監査：重要な判断をPRのApproveで承認する形を承認。発言は「その形で進めて」
- 21:10 AI、運用：PR #1 から #6 の名義を調べ、すべて goataka だった。オーナーは自分のPRをApproveできないため、選択肢を[0025](decisions/0025-approver-identity.md)にまとめた。ブランチ保護とルールセットは、無料プランの非公開リポジトリでは使えないことをAPIで確認した
- 21:12 AI、プロダクトマネージャー：承認の仕組みの採用を[0024](decisions/0024-approval-by-pr-review.md)に記録し、CODEOWNERS、ひな形の承認欄、Agent.md の承認ルールを追加
- 21:04 AI、開発：業務要件の[PR #6](https://github.com/goataka/tokiroku-by-ai/pull/6)をスカッシュマージ。根拠は[0012](decisions/0012-pr-merge-delegation.md)
- 21:13 AI、プロダクトマネージャー：画面を GitHub Pages で運用し、DBを切り替えられるつくりにするオーナーの指示を[0021](decisions/0021-github-pages-and-switchable-db.md)に記録
- 21:15 AI、設計：GitHub Pages のプランと利用制限、Supabase、Firebase の料金を公式ページで確認。非公開リポジトリの Pages には GitHub Pro 以上が要り、Pages の規約はパスワードの送信を避けるよう求めていることを確認した
- 21:17 AI、設計：[アーキテクチャ](../design/architecture.md)を Pages とデータアクセスの層の形に書き直し、[サービスの比較](../design/backend-comparison.md)と[費用見積もり](../design/cost-estimate.md)を作成。Supabase を第一候補として[0022](decisions/0022-first-backend-supabase.md)、リポジトリの形を[0023](decisions/0023-pages-repository.md)に未決で記録
- 21:17 AI、プロダクトマネージャー：claude.ai上の要件定義書の構成の方針を、Pages とDBの切り替えに合わせて更新
- 22:11 オーナー、経営者：プロジェクトの目的は運用の実証で、公開したいと表明。発言は「このプロジェクトの目的は運用の実証で、公開したいと考えている。」
- 22:20 AI、セキュリティ：公開前の点検として、全ブランチのファイルとコミット履歴、PR本文、コメントを調べた。トークン、鍵、メールアドレス、第三者の個人情報は見つからなかった。公開前に片付ける項目はスレッドで報告した
- 22:22 AI、プロダクトマネージャー：番号が重なっていた承認の記録を0024と0025に変え、記録のREADMEに番号の取り方を追加
- 22:30 AI、セキュリティ：公開に備え、記録と文書の個人名をオーナーに置き換え、claude.ai の非公開リンクを外した。対象は README、バックログ、0009、0010、0011、0024、作業記録。記録のREADMEに引用の扱いを追加。過去のコミットには元の表記が残る
- 22:15 オーナー、内部監査：コミット履歴の本名は残してよく、マシンアカウントを作ると回答。発言は「名前は大丈夫です。マシンアカウントを作ります。」
- 22:33 AI、セキュリティ：PR #1 から #11 の本文から、claude.ai の作業セッションと成果物への非公開リンクを外した
- 22:35 AI、プロダクトマネージャー：本名を残すことを[0027](decisions/0027-keep-real-name-in-history.md)、マシンアカウントを使うことを[0028](decisions/0028-machine-account.md)に記録
- 23:01 オーナー、システム部門：claude.ai のGitHub接続をAI用のマシンアカウント goabot に切り替えた。発言は「切り替えました。」
- 23:05 AI、運用：PR #13 の作成者が goabot になり、goabot が書き込み権限だけを持つことを確かめた。承認をPR画面のApproveで行うことを[0029](decisions/0029-approve-on-pr.md)に記録し、Agent.md の暫定運用を書き換えた
- 22:24 AI、プロダクトマネージャー：運用の実証として公開することを[0026](decisions/0026-public-for-operation-demo.md)に記録。重要な判断のため、オーナーの承認を待ってからマージする。根拠は[0024](decisions/0024-approval-by-pr-review.md)
