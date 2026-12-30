# 参考資料

意思決定の記録を短く保つため、決定の背景をここに分けて置きます。根拠は[0044](../records/decisions/0044-slim-decision-records.md)です。

## 置くもの

- **内容**：理由、選択肢と比較、調査の結果、検討の経緯、関連する記録や成果物
- **ファイル名**：記録と同じ連番と内容。例：`0044-slim-decision-records.md`
- **記録に結び付かない資料**：番号を付けず、内容の名前だけにする。例：`security-sources.md`
- **リンク**：意思決定の記録の「参考資料」の欄から、この資料へリンクする

## 扱い

- **承認**：オーナーの承認の対象ではない。決定はあくまで記録の側にある
- **承認を依頼するとき**：承認を依頼するPRには記録だけを入れる（[0035](../records/decisions/0035-approval-pr-records-only.md)）。参考資料は、その前に別のPRで入れておく
- **変更**：後から補ってよい。承認の時点の内容は Git の履歴でたどる

## 記録に結び付かない資料

- **勤怠の他社の画面との比べ**：[competitor-ui.md](competitor-ui.md)。日本の勤怠と近い業務の製品16の画面、利用者の不満、画面の型、取り込む点、似すぎの確かめ。[画面を直す設計図](../design/screen-redesign-plan.md)の元
- **手順の重さの採点（PURE）**：[pure-scorecard.md](pure-scorecard.md)。役割ごとの主な作業の手順の重さと、直す順
- **差し戻しと再レビューの理由**：[rework-causes.md](https://github.com/goataka/kynt-ai-team/blob/main/docs/references/rework-causes.md)。レビューのやり直しの理由の内訳と、出す前に防ぐ案、減る見込み、量り方
- **返事を待つ工程**：[owner-waits.md](https://github.com/goataka/kynt-ai-team/blob/main/docs/references/owner-waits.md)。オーナーの返事を待つ工程の洗い出しと、待ちを減らす形
- **組織と統制の文書を分ける案**：[team-repo-split.md](team-repo-split.md)。kynt-ai-team へ移すものと残すもの、順番、同じ事実を1か所にする案
- **保存先の差し替えの直し方**：[storage-swap-plan.md](storage-swap-plan.md)。2027年1月に予定している、保存先を差し替えられるつくりへの直し方の下書き
- **実証版の注意の見直し**：[demo-notice-review.md](demo-notice-review.md)。実証版の注意を1か所に集める時に、外すものと残すものとその理由
- **実証版の仮置きの洗い出し**：[provisional-inventory.md](provisional-inventory.md)。残っていた仮置きを1件ずつ、開発で決めるもの、製品企画が決めるもの、実証版の制約に分けた一覧
