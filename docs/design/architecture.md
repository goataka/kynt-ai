# アーキテクチャ

年末リリースに向けた、システムの構成と技術選定です。
製品名は未定のため、内部コード名 **kintai** を使います。
状態は**暫定**です。
業務要件の確定後に見直します。
根拠は[0018](../records/decisions/0018-architecture-provisional.md)です。

## 目次

- [前提](#前提)
- [構成](#構成)
- [技術スタック](#技術スタック)
- [環境](#環境)
- [認証と権限](#認証と権限)
- [データ](#データ)
- [CI/CD](#cicd)
- [リスクと対策](#リスクと対策)
- [関連](#関連)

## 前提

- 要件：[要件定義書 第2版](https://claude.ai/artifact/BEg94Rm9bNCHHonWW7x5ZP)
- 規模：従業員1000名以下の1社。根拠は[0009](../records/decisions/0009-single-company.md)で暫定
- 費用：使っていない時は月1000円以下。根拠は[0006](../records/decisions/0006-cost-limit.md)と[0010](../records/decisions/0010-cost-limit-interpretation.md)で暫定
- 運用地域：国内のみ

## 構成

- **方針**：無料枠のある従量課金のサーバーレス構成にし、待機時の費用を0円にする
- **実行基盤**：[Cloudflare Workers](https://developers.cloudflare.com/workers/platform/pricing/)
  - 画面：静的ファイルとして配信する。静的ファイルへのリクエストは無料かつ無制限
  - API：Workerで処理する
- **データベース**：[Cloudflare D1](https://developers.cloudflare.com/d1/platform/pricing/)
- **定期処理**：Cron Triggers。日次の集計とアラート判定に使う
- **ソース管理とCI/CD**：GitHub と GitHub Actions
- **ドメイン**：Cloudflareが無料で付ける workers.dev のサブドメインを使う

```text
利用者のブラウザ
  ├─ 画面の取得 → Workers の静的ファイル配信
  └─ API 呼び出し → Worker → D1
GitHub Actions → テスト → Workers へデプロイ
Cron Trigger → Worker → 日次の集計とアラート判定
```

## 技術スタック

- **言語**：TypeScript
- **実行環境**：Node.js のLTS版。開発とCIで使う
- **パッケージ管理**：pnpm
- **API**：Hono
- **画面**：React と Vite で作るSPA
- **データアクセス**：Drizzle ORM
- **入力チェック**：Zod
- **テスト**：Vitest。Workers向けの実行環境でAPIとD1を含めて試す
- **E2Eテスト**：Playwright。主要な流れのみ
- **自動チェック**：markdownlint-cli、actionlint、secretlint、prettier、ESLint
- **デプロイ**：Wrangler

## 環境

- **ローカル**：Wrangler のローカル実行とローカルのD1
- **検証**：PRのマージで自動デプロイする。検証用のD1を使う
- **本番**：オーナーのリリース判断の後に、AIがデプロイする。根拠は[0003](../records/decisions/0003-release-decision.md)
- **データベースの分離**：検証と本番でD1を分ける

## 認証と権限

- **ログイン**：メールアドレスとパスワード
  - 初期パスワード：管理者が発行する
  - 再設定：管理者が行う
  - メール送信：年末リリースでは使わない。外部のメール送信サービスを増やさないため
- **セッション**：HttpOnly、Secure、SameSite属性付きのCookie
- **パスワードの保存**：Web Crypto API の PBKDF2 でハッシュ化する
- **権限**：従業員、上長、管理者、監査担当の4つ
- **後から入れる**：シングルサインオン、多要素認証、パスワード再設定メール

## データ

- **原則**：打刻の元データは追記のみとし、修正は理由付きの別の記録にする
- **主なテーブル**：

| テーブル | 内容 |
| --- | --- |
| employees | 従業員、所属、上長、勤務形態、権限 |
| work_rules | 勤務形態ごとの所定時間、フレックスの清算期間、36協定の上限値 |
| punches | 打刻の元データ。追記のみ |
| punch_corrections | 打刻修正の申請と承認 |
| daily_summaries | 日ごとの集計結果。法定外、深夜、休日の時間 |
| leave_grants | 年次有給休暇の付与 |
| leave_requests | 休暇の申請と承認 |
| monthly_closings | 月次締めの状態とロック |
| audit_logs | 監査ログ。追記のみで、変更と削除を許さない |

- **集計の方式**：打刻と承認のたびに日次の集計を更新し、月次の表示は日次の集計を合計する
  - 理由：1回の処理のCPU時間を短く保つため
- **保存期間**：勤怠記録と監査ログは5年以上残す
- **バックアップ**：D1のTime Travelで7日分を戻せる。長期のバックアップは年明けに方式を決める

## CI/CD

- **PRごと**：自動チェック、単体テスト、APIのテスト、ビルド
- **mainへのマージ**：検証環境へ自動デプロイ
- **本番**：リリース判定メモを作り、オーナーの判断の後にデプロイ
- **GitHub Actions の依存**：`.github/workflows/actions.lock` で固定する
- **秘密情報**：CloudflareのAPIトークンはGitHubのリポジトリシークレットに置く

## リスクと対策

| リスク | 影響 | 対策 |
| --- | --- | --- |
| 無料枠のCPU時間は1リクエスト10ミリ秒まで | パスワードのハッシュ化や集計が上限を超えると処理が失敗する | 最初の週に試作して測る。超える場合は有料プラン月5ドルを経営者・財務部門に相談する |
| D1の無料枠は1データベース500MBまで | 1000名で数年使うと容量が足りなくなる可能性がある | 容量を毎月監視し、上限に近づいたら有料プランを相談する |
| 長期バックアップの保存先が未定 | Time Travelの7日を過ぎた障害から戻せない | 年明けに保存先を決める。R2は無料枠があるが、支払い方法の登録が要るかは未確認 |
| 外部サービスのアカウントがまだない | デプロイできない | システム部門としてのオーナーに、作成を依頼する |

## 関連

- [費用見積もり](cost-estimate.md)
- [リリース計画](../plan/release-plan.md)
- [バックログ](../plan/backlog.md)
- [0016 構成と技術の選定](../records/decisions/0016-architecture.md)
- [0017 認証方式](../records/decisions/0017-authentication.md)
