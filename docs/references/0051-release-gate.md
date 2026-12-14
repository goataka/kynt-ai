# 0051 承認したものだけを公開する仕組みの背景

記録：[0051](../records/decisions/0051-release-gate.md)

## 指示の受け取り方

- オーナーは、リリースの後は変更中の内容を承認なしにリリースできないようにし、そのうえで開発が滞留しないよう指示した（2026-12-14 10:40）
- 今は main へのマージがそのまま GitHub Pages に公開される（[Deploy](../../.github/workflows/deploy.yml)）。AIの判断でマージできるため、オーナーの承認なしに利用者へ届く
- 公開の仕方とオーナーの承認の方法を変えるため、[0048](../records/decisions/0048-approval-criteria.md) の決裁基準の「承認の仕組み」に当たる

## 比べた案

| 案 | 中身 | 良い点 | 足りない点 |
| --- | --- | --- | --- |
| 1. 公開用のブランチ（推し） | 公開は `release` ブランチからだけ。main から `release` へのリリースPRをオーナーがApproveする | 承認がPRに残り、今の承認の仕方（[0029](../records/decisions/0029-approve-on-pr.md)）と同じ。開発は main で止まらない | マージの方法に、スカッシュでないマージを足す設定が要る |
| 2. 公開の環境の承認 | Pages の環境に「Required reviewers」を付け、公開のたびにオーナーが Actions の画面で承認する | 設定だけで済む | main へのマージごとに承認待ちがたまる。承認がPRに残らない |
| 3. タグから公開 | 決めたタグを付けた版だけを公開する | 版が分かりやすい | タグは書き込みの権限で付けられるため、goabot だけで公開できてしまう |
| 4. 公開の前に見る場所 | main の版を `/preview/` などにも公開する | オーナーが公開の前に画面を触れる | 同じ場所のブラウザの保存（LocalStorage）を共有するため、開発中の版が利用者のデータの形を変えるおそれがある。利用者も開ける |

## 案1の動き

- **開発**：今まで通り main でPRを作り、AIの判断でマージする。main の変更は利用者に出ない。PRごとの自動確認（check、gitleaks、e2e）はそのまま
- **リリース**：AIが main から `release` へのリリースPRを作り、本文に判定の材料（変更、テストの結果、影響、既知の問題、費用）を書く。オーナーがApproveし、AIがマージすると公開される
- **守り**：
  - `release` のルールセットで、PRを必須にし、承認を1件にする。最後に push した人と別の人の承認を求める。goabot は自分のPRを承認できないため、承認できるのはオーナーだけになる
  - Pages の環境（github-pages）に公開してよいブランチを `release` だけにする。main や作業のブランチからは公開できない
  - `release` への直接の push、強制 push、削除を禁止する
- **マージの方法**：リリースPRはマージコミットにする。スカッシュにすると main と `release` の履歴が分かれ、次のリリースPRで衝突が起きやすい。main は今まで通りスカッシュだけ
- **切り戻し**：前に承認して公開した版に戻すだけなら、新しい内容が利用者に出ないため、オーナーの承認なしにAIが行える。`release` の上で、前に公開したコミットを選んで公開し直す。新しい直しを出す時は、リリースPRでオーナーの承認を受ける
- **公開の前に見る場所**：作らない（案4の理由）。リリースPRに、公開する版で通した自動確認の結果と、画面の画像を付ける
- **始める時**：初回のリリースの時。それまでは今まで通り main から公開する。初回は、`release` を今公開している版から作り、凍結した版を入れるリリースPRをオーナーのApproveでマージする。このApproveが、[0003](../records/decisions/0003-release-decision.md) の最終判断になる

## システム部門に頼む設定

始める時に頼む。中身は[システム部門の設定手順](../system-setup.md)に書く。

- Settings → General → Pull Requests：「Allow merge commits」をオン
- Settings → Rules → Rulesets：`release` のルールセットを取り込む（AIが用意する）
- Settings → Environments → github-pages → Deployment branches and tags：「Selected branches and tags」にし、`release` を足す
