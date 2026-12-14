# サーバー版の境目の設計（K-08 の下調べ）

サーバーのDBで複数の人が同じデータを使う（要件 K-08）ための、画面とサーバーの境目、非同期の約束、APIの一覧、表の形の案です。
足りない点と置き場所の比べは[保存先の差し替えと自社で動かす案](self-hosting-storage.md)にあり、この文書はその「次にすること」の1と2を、作る前の設計の形にしたものです。
状態：AIによる下調べで、何も決めていません。コードは変えていません。サービスには申し込んでいません。
調べた日：2026年12月14日。

## 目次

- [まとめ](#まとめ)
- [製品コンセプトとの関係](#製品コンセプトとの関係)
- [境目の形](#境目の形)
- [非同期の約束](#非同期の約束)
- [APIの一覧](#apiの一覧)
- [1つの操作を1つのトランザクションにする](#1つの操作を1つのトランザクションにする)
- [表の形](#表の形)
- [ログインと時刻](#ログインと時刻)
- [試しの版を残す](#試しの版を残す)
- [作る順番と大きさ](#作る順番と大きさ)
- [確かめ方](#確かめ方)
- [費用](#費用)
- [残る問い](#残る問い)

## まとめ

- **境目**：ユースケース（src/usecases）をサーバーで動かし、画面はAPIでユースケースを呼ぶ。業務の計算（src/domain）は画面とサーバーで同じものを使う
- **約束**：リポジトリの約束を `Promise` を返す形にし、人と期間で絞る関数を足す。LocalStorage の版も同じ約束で動かし、試しの版を残す
- **API**：書き込みは今の操作ごとに1つで16本、読み出しは画面ごとのまとまりで13本。画面が集まりを丸ごと読むことはやめる
- **守り**：1つの操作を、監査ログの追記を含めてDBの1つのトランザクションにする。打刻と監査ログは、DBの権限とトリガーで更新と削除を断る
- **順番**：5段階に分け、どの段階でも LocalStorage の版が動くようにする。費用は0円のまま進められる

## 製品コンセプトとの関係

確定した製品コンセプトは案5「AIが運用し、自社に合わせて変えてくれる勤怠」です（[製品コンセプト](../requirements/product-concept.md)）。
案5で使う会社に届けるには、次の3つが要ります。この設計は、そのうち1つ目の土台です。

- **自社のデータを複数の人で使う**：この文書の範囲
- **会社ごとの設定と変更の記録**：会社の設定を1つの表に版つきで置き、変えた理由を監査ログに残す（候補の新-8、新-10）
- **更新の配り方**：表の形の版と移行のSQLを、アプリの版と一緒に配る（[表の形](#表の形)）

## 境目の形

```text
画面（src/ui）
  └─ 呼び出しの約束（新しく作る src/client）……操作と読み出しの関数。どれも Promise を返す
       ├─ 試しの版：ブラウザの中でユースケースを呼ぶ（今のつくりを包む）
       └─ サーバーの版：HTTP でAPIを呼ぶ
サーバー（新しく作る server/）
  └─ API ……ログインした人を確かめ、ユースケースを1つ呼ぶ
       └─ ユースケース（src/usecases）……今のものを非同期にして使う
            └─ リポジトリの約束（src/data/repositories.ts）……非同期にする
                 └─ PostgreSQL の実装（新しく作る）
```

- **画面が知ること**：呼び出しの約束だけ。保存先がブラウザかサーバーかは知らない
- **サーバーで決めること**：誰が操作したか、今の時刻、IDの作り方。画面から受け取らない
- **共有するもの**：src/domain と src/usecases を、画面とサーバーの両方でビルドする。同じ計算の結果を保つため

## 非同期の約束

今の約束は値をすぐ返します（[足りない点](self-hosting-storage.md#差し替えに足りない点)の S-1）。
次の形に変える案です。関数の名前は今のものを残し、絞る関数を足します。

```typescript
/** 期間。両端を含む。日付は YYYY-MM-DD */
type DateRange = Readonly<{ first: string; last: string }>;

/** 打刻は追記だけ。変更と削除の関数を持たない */
type PunchRepository = Readonly<{
  append: (punch: Punch) => Promise<void>;
  listByEmployee: (
    employeeId: EmployeeId,
    range: DateRange,
  ) => Promise<readonly Punch[]>;
}>;

/** 監査ログは追記だけ。検索は条件つきで、件数の上限を持つ */
type AuditLogRepository = Readonly<{
  append: (log: AuditLog) => Promise<void>;
  search: (
    query: Readonly<{ range: DateRange; actorId?: EmployeeId; limit: number }>,
  ) => Promise<readonly AuditLog[]>;
}>;

/** 申請は人と期間、または承認する人で絞る */
type RequestRepository = Readonly<{
  save: (request: AttendanceRequest) => Promise<void>;
  listByEmployee: (
    employeeId: EmployeeId,
    range: DateRange,
  ) => Promise<readonly AttendanceRequest[]>;
  listPendingFor: (
    approverIds: readonly EmployeeId[],
  ) => Promise<readonly AttendanceRequest[]>;
}>;
```

- **丸ごとの `list()`**：従業員、勤務形態、会社の設定は、1000名でも小さいので残す。打刻、監査ログ、申請、月の記録、シフトは、人と期間で絞る関数だけにする
- **勤務表の週の前の日**：週40時間のため、期間の初日を含む週の日曜から読む。読む範囲はユースケースが決める
- **振替と代休**：別の月の日と入れ替えた申請を探すため、申請は「対象の日か入れ替えた日が期間に入る」もので絞る
- **契約テスト**：今の契約テスト（src/data/contract）を `await` で書き直し、メモリ、LocalStorage、PostgreSQL の3つに流す

## APIの一覧

書き込みは今のユースケースの関数と1対1にします。
読み出しは、画面が1回で描けるまとまりにします。どちらもログインした人の権限をサーバーで確かめます。

| 種類 | API | 呼ぶユースケース | 使う画面 |
| --- | --- | --- | --- |
| 書き込み | POST /api/punches | recordPunch | 打刻 |
| 書き込み | POST /api/requests | submitRequest | 申請 |
| 書き込み | POST /api/requests/{id}/withdraw | withdrawRequest | 申請 |
| 書き込み | POST /api/requests/{id}/decision | decideRequest | 承認 |
| 書き込み | POST /api/closes/{employeeId}/{month} | changeCloseStage | 勤務表、承認、締めと出力 |
| 書き込み | PUT /api/employees/{id} | saveEmployee | 従業員 |
| 書き込み | POST /api/employees/import | importEmployees | 従業員 |
| 書き込み | PUT /api/work-styles/{id} | saveWorkStyle | 勤務形態 |
| 書き込み | PUT /api/shifts/{month} | saveShiftMonth | シフト |
| 書き込み | PUT /api/settings/overtime-agreement | saveOvertimeAgreement | 36協定 |
| 書き込み | PUT /api/settings/closing-day | saveClosingDay | 会社の設定 |
| 書き込み | PUT /api/settings/calendar | saveCalendar | 会社の設定 |
| 書き込み | PUT /api/settings/leave-types | saveLeaveTypes | 会社の設定 |
| 書き込み | POST /api/session、DELETE /api/session | ログインとログアウト | ログイン |
| 書き込み | PUT /api/credentials/{id} | パスワードの発行と変更 | パスワード、従業員 |
| 読み出し | GET /api/timesheet/{employeeId}/{month} | monthlyTimesheetOf | 勤務表 |
| 読み出し | GET /api/leave/{employeeId} | leaveSummaryOf、annualLeaveGrantsOf | 休暇 |
| 読み出し | GET /api/overtime/{month} | overtimeReportOf、monthEndForecastFor | 36協定 |
| 読み出し | GET /api/status/{month} | statusSummaryOf | 状況 |
| 読み出し | GET /api/approvals | 承認待ちの申請と締め | 承認 |
| 読み出し | GET /api/payroll/{month} | payrollRowsOf、payrollMonthStateOf | 締めと出力 |
| 読み出し | GET /api/payroll/{month}.csv | toPayrollCsv | 締めと出力 |
| 読み出し | GET /api/audit-logs | searchAuditLogs | 監査ログ |
| 読み出し | GET /api/audit-logs.csv | toAuditCsv | 監査ログ |
| 読み出し | GET /api/notices | noticesFor | 知らせ |
| 読み出し | GET /api/employees、GET /api/work-styles、GET /api/settings | 一覧 | 各画面 |

- **画面の数え方**：今、保存先を読む画面は16ファイル。読み出しのAPIに替えると、どれも読み込み中の表示が要る
- **ドラフトの機能**：時季指定（#189）、面接指導の申出（#185）、割増賃金（#191）などは、範囲に入ったら同じ形で書き込みのAPIを1本ずつ足す
- **データ管理のタブ**：JSONの読み込みと置き換えは、サーバーの版では画面から外し、移し替えの道具にする（S-10）。書き出しはシステム管理者の読み出しのAPIにする
- **誤りの返し方**：ユースケースが投げる XxxRuleError と入力の誤り（input-field）を、HTTP 422 と、欄の名前と文のJSONで返す。画面の誤りの文は今のまま出せる

## 1つの操作を1つのトランザクションにする

- **今**：ブラウザの中で、書く前の値を覚え、失敗したら戻す（src/data/undo-log.ts）
- **サーバー**：APIの1回を、PostgreSQL の1つのトランザクションにする。ユースケースの中の保存と監査ログの追記は、同じトランザクションに入る。失敗したら両方とも残らない
- **同時の操作**：同じ人の同じ月の締めや、同じ申請の承認が同時に来た時は、行の版（`version` の列）で後の方を断る。画面は「ほかの人が先に変えました」と出して読み直す
- **打刻の二重押し**：画面が打刻ごとに作るIDを送り、同じIDの2回目は断らずに1回目の結果を返す。通信が切れて押し直しても、打刻が2つにならない

## 表の形

PostgreSQL 16 の案です。今の型の項目をそのまま列にし、深い入れ子の項目（勤務形態のパターン、会社の設定）は jsonb にします。

| 表 | 主な列 | 追記だけか | 索引 |
| --- | --- | --- | --- |
| employees | id、name、role、manager_id、hired_on、retired_on、本体の jsonb、version | いいえ | id |
| credentials | employee_id、salt、hash、iterations、changed_at | いいえ | employee_id |
| punches | id、employee_id、kind、location、punched_at | はい | employee_id と punched_at |
| audit_logs | id、actor_id、actor_roles、action、target_id、detail、before、after、reason、occurred_at | はい | occurred_at、actor_id と occurred_at |
| requests | id、applicant_id、kind、target_date、status、本体の jsonb、version | いいえ | applicant_id と target_date、status |
| work_styles | id、本体の jsonb、version | いいえ | id |
| settings | id（1行）、本体の jsonb、version | いいえ | なし |
| monthly_records | employee_id、month、本体の jsonb | いいえ | employee_id と month |
| monthly_closes | employee_id、month、stage、version | いいえ | employee_id と month |
| shift_assignments | id、employee_id、date、pattern_id | いいえ | employee_id と date |
| schema_migrations | version、applied_at | はい | version |

- **追記だけの守り**：アプリが使うDBの利用者から、punches と audit_logs の UPDATE と DELETE の権限を外す。加えて、2つの表に更新と削除を断るトリガーを置き、管理の利用者の誤りも防ぐ（S-9）
- **保存の期間**：記録は消さない。労働基準法第109条の5年（当分の間3年）を超えても、消す機能は作らない（法令と機能の対応表の L-21）
- **時刻の型**：打刻と監査ログの時刻は timestamptz。日付の区切りは Asia/Tokyo で計算する。今の計算（business-date）と同じ
- **移行**：表の形の版ごとに、番号つきのSQLのファイルを置き、起動の時に schema_migrations を見て足りない分だけ流す。今の `schemaVersion` の移行は、JSONを移し替える時だけに使う
- **データの量**：1000名の5年分で2.4GBの見込み（[自社で動かす案](self-hosting-storage.md#データの量の見込み)）。上の索引で、勤務表は1人1か月の読み出し、監査ログは期間の読み出しになる

## ログインと時刻

- **パスワード**：照合をサーバーで行い、ハッシュを画面に渡さない（S-6）。今の PBKDF2 の形（salt、iterations）をそのまま使い、移し替えた後に全員に発行し直す
- **セッション**：ログインでサーバーがランダムな値を作り、HttpOnly、Secure、SameSite=Strict の cookie で渡す。DBにはその値のハッシュと期限だけを置く（S-7）
- **書き込みの守り**：cookie に加え、書き込みのAPIは独自のヘッダーを要る形にし、ほかのサイトからの送信を断る
- **時刻**：`now` をサーバーの時計にする。打刻の時刻はサーバーで付け、画面から受け取らない（S-8、法令と機能の対応表の L-31）

## 試しの版を残す

- **ビルドの切り替え**：`VITE_STORAGE` が `local` なら今の LocalStorage の版、`api` ならサーバーの版の呼び出しの約束を使う（S-12）
- **公開の実証版**：GitHub Pages は `local` のままにする。個人の情報は公開の実証版に入れない
- **自社の版**：`api` でビルドした画面を、サーバーが一緒に配る

## 作る順番と大きさ

どの段階でも、公開の実証版（LocalStorage の版）は今のまま動かします。大きさはAIの見込みです。

| 段階 | すること | 足りない点 | 大きさ |
| --- | --- | --- | --- |
| 1 | リポジトリの約束と契約テストを非同期にし、絞る関数を足す。ユースケースと画面を `await` に直す | S-1、S-3、S-13 | 3日 |
| 2 | 呼び出しの約束（src/client）を作り、画面を保存先から切り離す。試しの版は中でユースケースを呼ぶ | S-12 | 2日 |
| 3 | サーバー（Node）とAPI、PostgreSQL の実装、表の形と移行のSQL、追記だけの守り | S-2、S-4、S-5、S-9、S-11 | 4日 |
| 4 | ログインとセッションをサーバーに移し、時刻をサーバーで付ける | S-6、S-7、S-8 | 2日 |
| 5 | 移し替えの道具、サーバーでの書き出し、Docker Compose、手順書、バックアップの手順 | S-10 | 3日 |

- **画面の通しテスト**：段階2の後、同じ Playwright のテストを、試しの版とサーバーの版の両方に流す
- **年末のリリースとの関係**：年末の範囲には入れない。2027年1月の計画（[リリース計画](../plan/release-plan.md)）のとおり

## 確かめ方

- **契約テスト**：GitHub Actions の services で PostgreSQL 16 を立て、メモリ、LocalStorage と同じ契約テストを流す
- **同じ結果**：試しのデータを両方の版に入れ、全員の全月の勤務表と給与向けの集計が同じになることを比べる
- **追記だけ**：アプリの利用者で punches と audit_logs を UPDATE と DELETE して、断られることを確かめるテストを置く
- **速さ**：架空の1000名の1か月分（src/testing/volume-data.ts）を入れ、勤務表、状況、監査ログの検索の時間を測る

## 費用

- **このプロジェクト**：0円のまま。GitHub Actions は公開のリポジトリでは料金がかからず、PostgreSQL は Actions の中で立てる。VPSやクラウドには申し込まない
- **使う会社**：自社のサーバーなら0円、VPSなら月935円から（[自社で動かす案](self-hosting-storage.md#自社で動かす案の比べ)）
- **申し込みが要る時**：このプロジェクトでサーバーを持つことになったら、費用の決裁の基準（[0048](../records/decisions/0048-approval-criteria.md)）に沿って先に承認をもらう

## 残る問い

作り始める前に決めることです。開発の中で決められるものは、作り始める時にAIが決めて作業記録に残します。

- **製品企画に聞くこと**：自社の版を届ける形（ソースと手順書だけか、Docker のイメージも配るか）。2027年1月の計画を立てる時にまとめて聞く
- **開発の中で決めること**：Node のサーバーの部品（標準の http か、小さなフレームワークか）、DBにつなぐ部品、cookie の期限
- **確かめていないこと**：朝の打刻が集中した時の速さ。段階3で測る
