# 利用者像ごとのユースケース

[利用者像](personas.md)ごとに、実際に使う場面（ユースケース）を並べ、それを確かめる[検証のシナリオ](../verification-scenarios.md)と画面の自動確認（e2e）に結び付けた一覧です。変更がどのユースケースに響くかを、この表の「影響する場所」から決め、そのシナリオを必ず通します。
オーナーの指示（2026-12-15 19:59）「検証に利用しているユーザーロールはどの様なパターンが定義されていますか？ペルソナ毎にユースケースを定義して、影響がある場合はシナリオ検証がされるようにしてください。」

## 目次

- [使い方](#使い方)
- [ユースケースの一覧](#ユースケースの一覧)
- [全部に影響する場所](#全部に影響する場所)
- [検証に使う権限と人](#検証に使う権限と人)

## 使い方

- **画面の自動確認との結び付け**：e2e のテストに `@UC-xx` と利用者像の `@P-xx` のタグを付ける。1つのユースケースに、タグの付いたテストが1つ以上要る。`pnpm lint` の `lint:use-cases`（[scripts/check-use-cases.mjs](../../scripts/check-use-cases.mjs)）が、タグの無いユースケース、一覧に無いタグ、無いシナリオの番号を見つけると落ちる
- **影響の決め方**：PRで変わったファイルを「影響する場所」と[全部に影響する場所](#全部に影響する場所)に照らし、当たったユースケースを影響ありとする（[scripts/affected-use-cases.mjs](../../scripts/affected-use-cases.mjs)）。`src` のファイルで、どのユースケースにも全部に影響する場所にも[影響を見ない場所](#影響を見ない場所)にも当たらないものが変わった時は、安全のためすべてのユースケースに影響ありとする。そのようなファイルがあると `lint:use-cases` も落ちる
- **影響した時に走るもの**：PRの E2E が、すべてのテストを Chrome で通したうえで、影響するユースケースのタグの付いたテストを Firefox と Safari でも通す。影響するユースケースと検証のシナリオの番号は、E2E の実行の要約（Summary）に出る
- **手で確かめるシナリオ**：影響するユースケースの検証のシナリオは、リリースの前の検証で必ず通す
- **足す、変える時**：画面や機能を足すPRで、当たるユースケースの行を直すか足す。新しい利用者や場面なら、[利用者像](personas.md)とこの表と検証のシナリオを同じPRで足す
- **見直し**：[チーム内の役割と点検](../team-roles.md)の利用者目線と品質が、毎週と、機能を足す時と、リリースの前に見直す

## ユースケースの一覧

影響する場所は、リポジトリの中のパスです。`*` は1つの階層の中、`**` はその下のすべてに当たります。

| UC | 利用者像 | 目的 | 主な流れ | 要件と受け入れ基準 | 検証のシナリオ | 影響する場所 |
| --- | --- | --- | --- | --- | --- | --- |
| UC-01 | P-01 経営者 | 自社に合うか、導入を判断する | 紹介ページで、できることとできないこと、費用、データの置き場所、試し方を読み、試しのデータで役割を選んで試す | K-12、AC-K16、K-23、AC-K42、K-24、AC-K43 | V-01 | `public/index.html`、`public/about/**`、`src/ui/WelcomePanel.tsx`、`src/ui/TryAsPanel.tsx` |
| UC-02 | P-01 経営者 | 法令違反の兆しを、月の途中で知る | 状況の一覧と知らせで、36協定の予告と月80時間超の人を見る | F-02、F-04、M-01、AC-F15、AC-M01、M-03、AC-M06、F-12、AC-F28、AC-F29、AC-F42、F-05、AC-F33、M-04、AC-M07、F-16、AC-F36、F-15、AC-F35、F-17、AC-F39、AC-F40、AC-F41 | V-08、V-21 | `src/ui/StatusPanel.tsx`、`src/domain/driver-hours.ts`、`src/ui/Notices.tsx`、`src/ui/OvertimePanel.tsx`、`src/domain/overtime-agreement.ts`、`src/domain/social-insurance.ts`、`src/domain/status-summary.ts`、`src/usecases/overtime.ts`、`src/usecases/status-summary.ts`、`src/usecases/notices.ts` |
| UC-03 | P-02 人事・労務 | 月を締め、給与向けのCSVを渡す | 締めと出力で対象月を選び、人ごとに締め、CSVを書き出す。締めていない人がいる時は確かめてから書き出す | G-01 から G-04、AC-G01 から AC-G12、G-09、AC-G14、G-05、AC-G16、A-08、AC-A09 から AC-A11、C-06、AC-C31 から AC-C33、A-10、AC-A07 | V-10、V-22、V-23 | `src/ui/ClosingPanel.tsx`、`src/domain/pc-log.ts`、`src/usecases/pc-log.ts`、`src/ui/CloseWarningConfirm.tsx`、`src/domain/closing.ts`、`src/domain/monthly-close.ts`、`src/domain/monthly-record.ts`、`src/usecases/monthly-close.ts`、`src/usecases/payroll.ts`、`src/usecases/csv.ts`、`src/ui/PremiumWageSection.tsx`、`src/usecases/premium-wage.ts`、`src/domain/premium-wage.ts`、`src/usecases/tardiness.ts` |
| UC-02 | P-01 経営者 | 法令違反の兆しを、月の途中で知る | 状況の一覧と知らせで、36協定の予告と月80時間超の人を見る | F-02、F-04、M-01、AC-F15、AC-M01、M-03、AC-M06、F-12、AC-F28、AC-F29、F-05、AC-F33、M-04、AC-M07、F-16、AC-F36、F-15、AC-F35、F-17、AC-F39、AC-F40、AC-F41 | V-08、V-21 | `src/ui/StatusPanel.tsx`、`src/domain/driver-hours.ts`、`src/ui/Notices.tsx`、`src/ui/OvertimePanel.tsx`、`src/domain/overtime-agreement.ts`、`src/domain/social-insurance.ts`、`src/domain/status-summary.ts`、`src/usecases/overtime.ts`、`src/usecases/status-summary.ts`、`src/usecases/notices.ts` |
| UC-03 | P-02 人事・労務 | 月を締め、給与向けのCSVを渡す | 締めと出力で対象月を選び、人ごとに締め、CSVを書き出す。締めていない人がいる時は確かめてから書き出す | G-01 から G-04、AC-G01 から AC-G12、G-09、AC-G14、AC-G22、G-05、AC-G16、A-08、AC-A09 から AC-A11、C-06、AC-C31 から AC-C33、A-10、AC-A07 | V-10、V-22、V-23 | `src/ui/ClosingPanel.tsx`、`src/domain/pc-log.ts`、`src/usecases/pc-log.ts`、`src/ui/CloseWarningConfirm.tsx`、`src/domain/closing.ts`、`src/domain/monthly-close.ts`、`src/domain/monthly-record.ts`、`src/usecases/monthly-close.ts`、`src/usecases/payroll.ts`、`src/usecases/csv.ts`、`src/ui/PremiumWageSection.tsx`、`src/usecases/premium-wage.ts`、`src/domain/premium-wage.ts`、`src/usecases/tardiness.ts` |
| UC-04 | P-02 人事・労務 | 年次有給休暇の付与と年5日を管理する | 休暇のタブで付与、残り、年5日、管理簿を見る | E-01 から E-04、E-07、AC-E01 から AC-E09、AC-E18、AC-E19、E-11、AC-E10、AC-E11、E-12、AC-E30 から AC-E32、E-10、AC-E33 から AC-E36、E-13、AC-E38、E-15、AC-E40、E-06、AC-E22、AC-E23、AC-E26、AC-E41 | V-07、V-26 | `src/ui/LeavePanel.tsx`、`src/domain/family-leave.ts`、`src/usecases/family-leave.ts`、`src/usecases/attendance-rate.ts`、`src/usecases/leave-designation.ts`、`src/ui/LeaveDesignationForm.tsx`、`src/ui/AnnualLeaveRemaining.tsx`、`src/domain/leave.ts`、`src/usecases/leave.ts`、`src/usecases/leave-plan.ts`、`src/ui/LeavePlanForm.tsx`、`src/ui/HourlyAnnualLeaveForm.tsx` |
| UC-05 | P-02 人事・労務 | 人と勤務の決まりを登録し、変える | 従業員、勤務形態、休日と休暇を登録し、変更の適用日を決める | B-01 から B-09、H-01、AC-H01 から AC-H14、AC-B01 から AC-B13、AC-K53、C-09、AC-H16、AC-H17、F-09、AC-H18、F-11、AC-H19、AC-C29、F-08、AC-F25 から AC-F27、AC-H20、K-28、AC-K62、AC-K63、E-09、AC-E24、AC-E25、AC-E37、F-14、AC-F34、C-11、AC-C37、E-14、AC-E39、H-06、AC-H21 | V-16、V-17、V-18、V-37 | `src/ui/EmployeesPanel.tsx`、`src/domain/other-employer-hours.ts`、`src/domain/minor-worker.ts`、`src/ui/WorkStylesPanel.tsx`、`src/ui/CompanyPanel.tsx`、`src/domain/work-style.ts`、`src/domain/company-settings.ts`、`src/usecases/employees.ts`、`src/usecases/employment.ts`、`src/usecases/work-styles.ts`、`src/usecases/settings.ts`、`src/usecases/rule-settings.ts`、`src/domain/absence.ts`、`src/domain/date-period.ts`、`src/domain/fixed-term-contract.ts` |
| UC-06 | P-03 上長 | 部下の申請と月の確定を、漏れなく承認する | 承認のタブで件数を見て、承認か理由を付けて差し戻す。代理承認者も承認する | D-04 から D-06、AC-D01 から AC-D07、AC-D18、AC-D24、K-26、AC-K49、AC-K52、D-12、AC-D25、D-11、AC-D26、D-14、AC-D28、D-10、AC-D13、D-07、AC-D29 | V-06、V-10、V-24 | `src/ui/ApprovalPanel.tsx`、`src/ui/TwoStepApprovalForm.tsx`、`src/ui/request-summary.ts`、`src/domain/approval.ts`、`src/domain/request.ts`、`src/usecases/requests.ts`、`src/usecases/monthly-close.ts`、`src/ui/RequestPanel.tsx` |
| UC-07 | P-03 上長 | 部下の働きすぎに、月末より前に気づく | 状況の一覧と36協定のタブで、部下の予告と打刻漏れを見る | F-02、F-04、M-01、AC-F15、AC-M01 から AC-M03、M-02、AC-M04、K-25、AC-K45 | V-08、V-21 | `src/ui/StatusPanel.tsx`、`src/ui/OvertimePanel.tsx`、`src/domain/status-summary.ts`、`src/domain/today-status.ts`、`src/domain/overtime-agreement.ts`、`src/usecases/status-summary.ts`、`src/usecases/overtime.ts` |
| UC-08 | P-04 従業員 | 手早く打刻する | 今の状態と時刻を見て、次に押す大きなボタンを押す。間違えた時は打刻修正を申請する | A-01 から A-05、AC-A01 から AC-A06、AC-K06、K-25、AC-K44、K-26、AC-K48、AC-K51、A-11、AC-A08、AC-C30、A-12、AC-A12、A-13、AC-A13 | V-03、V-14 | `src/ui/PunchPanel.tsx`、`src/ui/WorkSitesForm.tsx`、`src/domain/away-time.ts`、`src/ui/punch-status.ts`、`src/domain/punch.ts`、`src/domain/punch-sequence.ts`、`src/domain/visit.ts`、`src/domain/effective-punches.ts`、`src/usecases/punch.ts` |
| UC-09 | P-04 従業員 | 残業、休暇、打刻修正、振替を申請する | 申請のタブで種類を選び、日と理由を入れて申請し、結果を見る | D-01 から D-03、D-09、AC-D01 から AC-D24、AC-K50、D-12、AC-D25、D-13、AC-D27 | V-06、V-07、V-38 | `src/ui/RequestPanel.tsx`、`src/ui/request-summary.ts`、`src/domain/request.ts`、`src/domain/substitute-holiday.ts`、`src/usecases/requests.ts`、`src/usecases/substitute-holiday.ts` |
| UC-10 | P-04 従業員 | 自分の時間を確かめ、月を確定する | 勤務表で日ごとの時間と印を見て、月を確定する | C-01 から C-05、AC-C01 から AC-C15、K-26、AC-K46、C-10、AC-C34 から AC-C36、K-27、AC-K61、A-10、AC-A01 から AC-A06、C-08、AC-C38 | V-03、V-09 | `src/ui/TimesheetPanel.tsx`、`src/ui/PrintableTimesheet.tsx`、`src/domain/attendance-flags.ts`、`src/domain/attention-guide.ts`、`src/domain/work-intervals.ts`、`src/domain/night.ts`、`src/usecases/timesheet.ts`、`src/usecases/attendance.ts`、`src/ui/CalculationBasisList.tsx`、`src/domain/calculation-basis.ts`、`src/domain/tardiness.ts`、`src/domain/flex-settlement.ts` |
| UC-11 | P-05 シフト・短時間 | スマートフォンで打刻し、夜勤も正しく数える | スマートフォンで打刻し、日をまたぐ勤務を勤務表で見る | A-01、C-04、AC-C04、AC-K06、K-25、AC-K44、K-26、AC-K46、F-10、AC-F23、AC-F24 | V-04、V-14 | `src/ui/PunchPanel.tsx`、`src/ui/punch-status.ts`、`src/ui/TimesheetPanel.tsx`、`src/domain/night.ts`、`src/usecases/notices.ts`、`src/domain/business-date.ts`、`src/ui/styles.css` |
| UC-12 | P-03 上長、P-05 シフト・短時間 | 日ごとのシフトを割り当てる | 店長がシフトのタブで月と人を選び、日ごとの勤務パターンを保存する | B-02、B-07、AC-B05、AC-B16、AC-B17、C-12、AC-C39、B-11、AC-B38、AC-B39 | V-19、V-37 | `src/ui/ShiftPanel.tsx`、`src/usecases/shift-assignments.ts`、`src/domain/on-call.ts`、`src/domain/shift.ts`、`src/usecases/shifts.ts`、`src/domain/rest-interval.ts` |
| UC-13 | P-06 フレックス・裁量 | 自分の働きすぎに気づく | 勤務表と知らせで、法定外と36協定の予告、週40時間と月80時間を見る。月80時間を超えた月は、医師の面接指導を申し出る | B-03、B-04、F-02、AC-C26、AC-F18、F-13、AC-F30 から AC-F32、C-07、AC-C20 から AC-C22、C-13、AC-C40 | V-05、V-25 | `src/ui/TimesheetPanel.tsx`、`src/domain/rest-interval.ts`、`src/ui/Notices.tsx`、`src/domain/work-time.ts`、`src/usecases/overtime.ts`、`src/usecases/notices.ts`、`src/ui/HealthInterviewPanel.tsx`、`src/domain/health-interview.ts`、`src/usecases/health-interview.ts`、`src/domain/health-measure.ts`、`src/usecases/health-measure.ts` |
| UC-14 | P-07 監査 | 誰がいつ何をしたかを追う | 監査ログのタブで期間と人で探し、CSVで書き出す。会社のルールの変更だけに絞り、理由と承認を見る | I-01 から I-03、AC-I01 から AC-I03、I-07、AC-I07、I-05、AC-I08 | V-11、V-27 | `src/ui/AuditPanel.tsx`、`src/ui/ChangeNoteFields.tsx`、`src/domain/rule-change.ts`、`src/domain/audit-log.ts`、`src/usecases/audit.ts`、`src/usecases/audit-view.ts`、`src/usecases/correction-ranking.ts` |
| UC-15 | P-08 システム管理者 | データを失わないよう控え、戻す | データ管理のタブでJSONを書き出し、読み込んで戻す | K-02、K-05、K-13、AC-K02、AC-K05、AC-K12、K-30、AC-K65 | V-13、V-27、V-28、V-34 | `src/ui/DataPanel.tsx`、`src/usecases/data-management.ts`、`src/data/backup.ts`、`src/usecases/auth.ts` |
| UC-16 | P-08 システム管理者 | アカウントを配り、守る | 従業員を登録してパスワードを発行し、本人が最初のログインで自分のパスワードに決め直す。違うパスワードでは入れない | J-03 から J-07、AC-J03 から AC-J07、AC-K34、K-29、AC-K64、K-31、AC-K66 | V-02、V-12 | `src/ui/LoginPanel.tsx`、`src/ui/AutoLogoutForm.tsx`、`src/domain/login-lock.ts`、`src/ui/PasswordPanel.tsx`、`src/ui/FirstPasswordPanel.tsx`、`src/ui/session.ts`、`src/domain/credential.ts`、`src/domain/role.ts`、`src/domain/visibility.ts`、`src/usecases/auth.ts` |
| UC-17 | P-09 財務部門 | 勤怠の集計を受け取り、給与計算に使う | 人事から給与向けのCSVを受け取るか、給与の担当の権限で自分で書き出し、列と未確定の印を確かめて給与ソフトに読み込む | G-04、AC-G04、AC-G08、G-08、AC-G13、K-32、AC-K67 | V-39 | `src/usecases/payroll.ts`、`src/usecases/csv.ts`、`src/domain/monthly-record.ts`、`src/domain/role.ts` |
| UC-18 | P-10 導入する担当 | 自社のデータで使い始める | 何も無いブラウザの「自社で始める」で、会社の名前と最初のシステム管理者を登録し、勤務形態、休日、36協定、締め日、従業員の順に入れる。試しのデータで試した後は「データを消して自社で始める」で始め直す | K-01、AC-K01、AC-K33、AC-K35、AC-H01、K-26、AC-K47 | V-40 | `src/ui/StartPanel.tsx`、`src/ui/LoginPanel.tsx`、`src/ui/DataPanel.tsx`、`src/usecases/data-management.ts`、`src/usecases/employees.ts`、`src/usecases/settings.ts` |

## 全部に影響する場所

ここに当たる変更は、すべてのユースケースに影響ありとします。画面の土台、計算の土台、保存、試しのデータ、e2e の共通の手順、依存するパッケージ、多くの画面で使う部品（表示の形、書き出し、誤りの出し方、版、版の切り替え）です。

- `src/ui/App.tsx`
- `src/ui/useAppState.ts`
- `src/main.tsx`
- `src/ui/frame-guard.ts`
- `src/domain/time-calculation.ts`
- `src/usecases/work-dates.ts`
- `src/domain/flex-settlement.ts`
- `src/domain/variable-yearly.ts`
- `src/domain/audit-chain.ts`
- `src/domain/sha256.ts`
- `src/domain/calendar.ts`
- `src/domain/employee.ts`
- `src/usecases/dependencies.ts`
- `src/usecases/actor.ts`
- `src/build/**`
- `e2e/helpers.ts`
- `playwright.config.ts`
- `package.json`
- `pnpm-lock.yaml`
- `vite.config.ts`
- `app/index.html`
- `src/demo/**`
- `src/data/**`
- `src/ui/ErrorBoundary.tsx`
- `src/ui/StatusMessage.tsx`
- `src/ui/TableScroll.tsx`
- `src/ui/MonthPicker.tsx`
- `src/ui/OutOfScope.tsx`
- `src/ui/download.ts`
- `src/ui/field-error.ts`
- `src/ui/format.ts`
- `src/ui/storage-notice.ts`
- `src/ui/version.ts`
- `src/ui/SiteSwitch.tsx`
- `src/ui/Icon.tsx`
- `src/ui/manual-links.ts`
- `src/ui/tabs.ts`
- `src/domain/input-problem.ts`
- `src/domain/out-of-scope.ts`
- `src/usecases/input-field.ts`

## 影響を見ない場所

テストだけに使うファイルです。画面の動きを変えないので、影響するユースケースを決める時に見ません。

- `**/*.test.ts`
- `**/*.test.tsx`
- `src/testing/**`
- `src/usecases/test-dependencies.ts`
- `src/usecases/fixtures/**`

## 検証に使う権限と人

画面の権限は7つです。検証と e2e では、[試しのデータ](test-data.md)の次の人でログインします。

| 権限 | 試しの人 | 当たる利用者像 |
| --- | --- | --- |
| 従業員 | E004、E005、E006、E007、E009、E011 | P-04、P-05、P-06 |
| 上長 | E003、E008 | P-03 |
| 人事・労務 | E002 | P-02。P-09 財務部門には、E002 が給与向けのCSVを渡す |
| 給与の担当 | E030 | P-09。勤務表を読み、給与向けのCSVを自分で書き出す |
| 監査 | E010 | P-07 |
| システム管理者 | E001 | P-08。P-10 導入する担当は、自社で始める時に登録する最初のシステム管理者 |
| 経営者 | E001 | P-01 |
