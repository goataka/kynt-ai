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
- 23:04 AI、セキュリティ：PR #13 のマージコミットに goabot の登録メールアドレスが入ったことに気付き、マージを止めた
- 23:09 オーナー、内部監査：goabot のメールを非公開に設定し、履歴の書き換えを承認。発言は「設定した、書き換えてOK」
- 23:12 AI、セキュリティ：main の最新コミット1件の作成者メールを noreply に置き換え、main を強制更新した。内容とメッセージと日時は変えていない。書き換え前の状態は作業環境に控えた。根拠は[0030](decisions/0030-rewrite-machine-account-email.md)
- 23:13 オーナー、内部監査：PR #10 を閉じた
- 23:14 オーナー、経営者：LICENSE を MIT とし、GitHubサポートへの削除依頼はしないと回答。発言は「MIT案で。サポートは依頼なしで。」
- 23:16 AI、プロダクトマネージャー：サポートへ依頼しないことを[0031](decisions/0031-no-support-request.md)に記録
- 23:15 オーナー、内部監査：承認を依頼するPRに未決を残さないよう指示。発言は「未決が残った状態で依頼しないように。」
- 23:15 AI、運用：オーナーの指示で古いブランチ docs/audit-records、docs/product-name-tokiroku、wip/scaffold の削除を試した。GitHubへの接続で拒否され、削除できていない。docs/decision-public-demo はすでに削除されていた
- 23:17 AI、プロダクトマネージャー：未決を残さないルールを[0032](decisions/0032-no-pending-in-approval-request.md)に記録し、Agent.md と記録のREADMEに追加。0025 を置き換えにした。なお 0031 は、このルールの前に別のPR #16 でマージ済み
- 23:26 オーナー、システム部門：Supabase を使わず、当面は LocalStorage を使うよう指示。発言は「Supabaseは使わず、LocalStorageをしばらくは利用して。」
- 23:30 AI、設計：LocalStorage を使うことを[0034](decisions/0034-localstorage-first.md)に記録し、0022 を置き換えにした。アーキテクチャ、サービスの比較、費用見積もり、バックログ、リリース計画、業務要件の一覧、オーナーへの質問を直した。LocalStorage の容量はブラウザごとに約5MiBで、Safari は7日間操作のないサイトのデータを消すことがある。どちらも MDN で確認した
- 23:34 オーナー、内部監査：承認を依頼するPRは記録だけにし、必要な修正は承認後に自動で行うよう指示。発言は「私へのPRはあくまでも承認記録なので、必要な個所の修正は承認された後に自動で変更してください。」
- 23:34 オーナー、内部監査：オーナーの指示とAIの判断を区別して監査できるよう指示。発言は「なお、私の指示による内容と、AI自身で決めた内容は区別して後で監査できるようにしておいてください。」
- 23:38 AI、プロダクトマネージャー：PR #15 を意思決定の記録だけにし、LICENSE、README、設計と計画の文書、作業記録の更新を、承認後に出すブランチ docs/apply-public-and-name に分けた。出どころ：オーナーの指示 23:34
- 23:45 AI、プロダクトマネージャー：2つのルールを[0035](decisions/0035-approval-pr-records-only.md)と[0036](decisions/0036-separate-owner-and-ai-decisions.md)に記録し、Agent.md、記録のREADME、ひな形に加えた。既存の記録0001〜0034に出どころの欄を足し、判断できない3件は要確認とした。出どころ：オーナーの指示 23:34
- 23:46 オーナー、内部監査：決定済みの記録を変えないよう指示。発言は「過去の決定済みの記録を変更してはダメです。」
- 23:48 AI、プロダクトマネージャー：要件定義の作業で既存の記録に加えた変更を元に戻した。PR #6 で 0016 と 0017 の状態を置き換えに変え、0010 に関連の行を足していた。PR #18 で 0022 の状態と決定者を変え、関連の行を足していた。置き換えの関係は、新しい記録の 0018、0019、0034 に書いてある。ほかのスレッドが足した出どころの行には触れていない
- 23:47 オーナー、内部監査：承認できるのはオーナーだけにし、それ以外のPRは自由にマージしてよいと指示。発言は「また、このリポジトリは私しか承認できない仕組みにして、逆に他は自由にマージして良いです。」
- 23:55 AI、プロダクトマネージャー：決定済みの記録へ加えた変更を、新しいコミットで元に戻した。0001〜0034 の出どころの欄（PR #19）、0007 の状態（PR #4）、0009、0010、0011、0024 の個人名と非公開リンクの置き換え（PR #11）、0025 の状態（PR #17）。0024 と 0025 の番号の付け直し（PR #9）は、戻すと番号が重なりリンクが切れるため戻していない。出どころを[0039](decisions/0039-origins-of-records-0001-0034.md)、記録を変えないルールを[0038](decisions/0038-keep-decided-records-unchanged.md)、承認できるのはオーナーだけという方針を[0040](decisions/0040-only-owner-approves.md)に記録し、Agent.md、記録のREADME、ひな形、CODEOWNERS の説明に加えた。出どころ：オーナーの指示 23:46、23:47

## 2026-12-13

- 18:15 オーナー、内部監査：2026-12-12 23:47 の指示の「リポジトリ」は「フォルダ」の言い間違いと訂正。承認が要るのは意思決定の記録のフォルダだけ。発言は「これは間違いです。「リポジトリ」ではなく、「フォルダ」でした。そこだけ私が承認が必要な仕組みに。」
- 18:15 オーナー、システム部門：リポジトリ名を tokiroku-by-ai から kynt-ai に変えた。可視性は非公開のまま。発言は「あ、リポジトリ名を変えました。」
- 18:20 AI、運用：作業環境の接続先を goataka/kynt-ai に付け直した。PR #15 の通知も新しい名前で受け直した
- 18:22 AI、プロダクトマネージャー：訂正を[0041](decisions/0041-owner-approval-for-decisions-folder.md)に記録し、CODEOWNERS から CODEOWNERS 自体を外した。Agent.md と記録のREADMEの承認の対象を記録のフォルダに直した。CODEOWNERS も承認の対象に含めるかはオーナーに確かめる。出どころ：オーナーの指示 18:15
- 18:18 オーナー、内部監査：CODEOWNERS を承認の対象に戻すかの判断をAIに任せた。発言は「適切な方に。」
- 18:20 AI、セキュリティ：CODEOWNERS を承認の対象に戻し、[0042](decisions/0042-codeowners-under-owner-approval.md)に記録した。Agent.md と記録のREADMEの承認の対象を直した。出どころ：AIの判断（オーナーが判断を任せた 18:18）
- 18:19 オーナー、システム部門：古いブランチを削除したと連絡。発言は「ブランチは削除しました。」
- 18:20 AI、運用：リモートのブランチ一覧で、docs/audit-records、docs/product-name-tokiroku、docs/apply-public-and-name が消えたことを確かめた。wip/scaffold は残っている。出どころ：オーナーの指示（2026-12-12 23:14 のブランチ削除の依頼）
