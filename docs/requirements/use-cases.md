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
- **受け入れ基準との結び付け**：この表には受け入れ基準の番号を書かず、[受け入れ基準](acceptance-criteria.md)の「要件」の欄に、当たるユースケースの番号を書く。同じ対応を2か所に書くと、片方の書き漏れと、同じ行の重なりが起きるため。1つのユースケースの基準は、受け入れ基準の文書を番号（UC-03 など）で探すとそろう。`lint:use-cases` が、一覧に無い番号と、この表に書いた受け入れ基準の番号を見つけると落ちる
- **影響の決め方**：PRで変わったファイルを「影響する場所」と[全部に影響する場所](#全部に影響する場所)に照らし、当たったユースケースを影響ありとする（[scripts/affected-use-cases.mjs](../../scripts/affected-use-cases.mjs)）。`src` のファイルで、どのユースケースにも全部に影響する場所にも[影響を見ない場所](#影響を見ない場所)にも当たらないものが変わった時は、安全のためすべてのユースケースに影響ありとする。そのようなファイルがあると `lint:use-cases` も落ちる
- **影響した時に走るもの**：PRの E2E が、すべてのテストを Chrome で通したうえで、影響するユースケースのタグの付いたテストを Firefox と Safari でも通す。影響するユースケースと検証のシナリオの番号は、E2E の実行の要約（Summary）に出る
- **手で確かめるシナリオ**：影響するユースケースの検証のシナリオは、リリースの前の検証で必ず通す
- **足す、変える時**：画面や機能を足すPRで、当たるユースケースの行を直すか足す。新しい利用者や場面なら、[利用者像](personas.md)とこの表と検証のシナリオを同じPRで足す
- **見直し**：[チーム内の役割と点検](https://github.com/goataka/kynt-ai-team/blob/main/docs/team-roles.md)の利用者目線と品質が、毎週と、機能を足す時と、リリースの前に見直す

## ユースケースの一覧

影響する場所は、リポジトリの中のパスです。`*` は1つの階層の中、`**` はその下のすべてに当たります。

| UC | 利用者像 | 目的 | 主な流れ | 要件 | 検証のシナリオ | 影響する場所 |
| --- | --- | --- | --- | --- | --- | --- |
| UC-01 | P-01 経営者 | 自社に合うか、導入を判断する | 紹介ページで、できることとできないこと、費用、データの置き場所、試し方を読み、試しのデータで役割を選んで試す | K-12、K-23、K-24 | V-01 | `public/index.html`、`public/about/**`、`src/ui/WelcomePanel.tsx`、`src/ui/TryAsPanel.tsx` |
| UC-02 | P-01 経営者 | 法令違反の兆しを、月の途中で知る | 状況の一覧と知らせで、36協定の予告と月80時間超の人を見る | F-02、F-04、M-01、M-03、F-12、F-05、M-04、F-16、F-15、F-17 | V-08、V-21 | `src/ui/StatusPanel.tsx`、`src/domain/driver-hours.ts`、`src/ui/Notices.tsx`、`src/ui/notice-items.ts`、`src/ui/OvertimePanel.tsx`、`src/domain/overtime-agreement.ts`、`src/domain/social-insurance.ts`、`src/domain/status-summary.ts`、`src/usecases/overtime.ts`、`src/usecases/status-summary.ts`、`src/usecases/notices.ts` |
| UC-03 | P-02 人事・労務 | 月を締め、給与向けのCSVを渡す | 締めと出力で対象月を選び、人ごとに締め、CSVを書き出す。締めていない人がいる時は確かめてから書き出す | G-01 から G-04、G-09、G-05、A-08、C-06、A-10 | V-10、V-22、V-23 | `src/ui/ClosingPanel.tsx`、`src/ui/SubTabs.tsx`、`src/ui/PreviousMonthNote.tsx`、`src/domain/pc-log.ts`、`src/usecases/pc-log.ts`、`src/ui/CloseWarningConfirm.tsx`、`src/domain/closing.ts`、`src/domain/monthly-close.ts`、`src/domain/monthly-record.ts`、`src/usecases/monthly-close.ts`、`src/usecases/payroll.ts`、`src/usecases/csv.ts`、`src/ui/PremiumWageSection.tsx`、`src/usecases/premium-wage.ts`、`src/domain/premium-wage.ts`、`src/usecases/tardiness.ts`、`src/ui/PersonTimesheet.tsx` |
| UC-04 | P-02 人事・労務 | 年次有給休暇の付与と年5日を管理する | 休暇のタブで付与、残り、年5日、管理簿を見る | E-01 から E-04、E-07、E-11、E-12、E-10、E-13、E-15、E-06 | V-07、V-26 | `src/ui/LeavePanel.tsx`、`src/ui/AnnualLeaveOverview.tsx`、`src/usecases/annual-leave-overview.ts`、`src/ui/UnrestedLeaveList.tsx`、`src/usecases/unrested-leave.ts`、`src/domain/partial-rest.ts`、`src/usecases/leave-text.ts`、`src/domain/family-leave.ts`、`src/usecases/family-leave.ts`、`src/usecases/attendance-rate.ts`、`src/usecases/leave-designation.ts`、`src/ui/LeaveDesignationForm.tsx`、`src/ui/AnnualLeaveRemaining.tsx`、`src/domain/leave.ts`、`src/usecases/leave.ts`、`src/usecases/leave-plan.ts`、`src/ui/LeavePlanForm.tsx`、`src/ui/HourlyAnnualLeaveForm.tsx` |
| UC-05 | P-02 人事・労務 | 人と勤務の決まりを登録し、変える | 従業員、勤務形態、休日と休暇を登録し、変更の適用日を決める | B-01 から B-09、H-01、C-09、F-09、F-11、F-08、K-28、E-09、F-14、C-11、E-14、H-06 | V-16、V-17、V-18、V-37 | `src/ui/EmployeesPanel.tsx`、`src/ui/EmployeeList.tsx`、`src/usecases/employee-plans.ts`、`src/ui/CancelButton.tsx`、`src/ui/Disclosure.tsx`、`src/domain/other-employer-hours.ts`、`src/domain/minor-worker.ts`、`src/ui/WorkStylesPanel.tsx`、`src/ui/CompanyPanel.tsx`、`src/domain/work-style.ts`、`src/domain/company-settings.ts`、`src/usecases/employees.ts`、`src/usecases/employment.ts`、`src/usecases/work-styles.ts`、`src/usecases/settings.ts`、`src/usecases/rule-settings.ts`、`src/domain/absence.ts`、`src/domain/date-period.ts`、`src/domain/fixed-term-contract.ts`、`src/domain/privileged-employee.ts` |
| UC-06 | P-03 上長 | 部下の申請と月の確定を、漏れなく承認する | 承認のタブで件数を見て、承認か理由を付けて差し戻す。代理承認者も承認する | D-04 から D-06、K-26、D-12、D-11、D-14、D-10、D-07 | V-06、V-10、V-24 | `src/ui/ApprovalPanel.tsx`、`src/ui/DayLabel.tsx`、`src/usecases/leave-text.ts`、`src/ui/TwoStepApprovalForm.tsx`、`src/ui/request-summary.ts`、`src/domain/approval.ts`、`src/domain/request.ts`、`src/usecases/requests.ts`、`src/usecases/monthly-close.ts`、`src/ui/RequestPanel.tsx`、`src/ui/useRepeatedSubmit.ts`、`src/ui/PersonTimesheet.tsx` |
| UC-07 | P-03 上長 | 部下の働きすぎに、月末より前に気づく | 状況の一覧と36協定のタブで、部下の予告と打刻漏れを見る | F-02、F-04、M-01、M-02、K-25 | V-08、V-21 | `src/ui/StatusPanel.tsx`、`src/ui/TodayStatus.tsx`、`src/ui/OvertimePanel.tsx`、`src/domain/status-summary.ts`、`src/domain/today-status.ts`、`src/domain/overtime-agreement.ts`、`src/usecases/status-summary.ts`、`src/usecases/overtime.ts`、`src/ui/PersonTimesheet.tsx` |
| UC-08 | P-04 従業員 | 手早く打刻する | 今の状態と時刻を見て、次に押す大きなボタンを押す。間違えた時は打刻修正を申請する | A-01 から A-05、K-25、K-26、A-11、A-12、A-13 | V-03、V-14 | `src/ui/PunchPanel.tsx`、`src/ui/WorkSitesForm.tsx`、`src/domain/away-time.ts`、`src/ui/punch-status.ts`、`src/domain/punch.ts`、`src/domain/punch-sequence.ts`、`src/domain/visit.ts`、`src/domain/effective-punches.ts`、`src/usecases/punch.ts` |
| UC-09 | P-04 従業員 | 残業、休暇、打刻修正、振替を申請する | 申請のタブで種類を選び、日と理由を入れて申請し、結果を見る | D-01 から D-03、D-09、D-12、D-13 | V-06、V-07、V-38 | `src/ui/RequestPanel.tsx`、`src/ui/useRepeatedSubmit.ts`、`src/ui/OwnRequests.tsx`、`src/ui/request-draft.ts`、`src/usecases/returned-requests.ts`、`src/ui/own-requests.ts`、`src/usecases/leave-text.ts`、`src/ui/request-summary.ts`、`src/domain/request.ts`、`src/domain/substitute-holiday.ts`、`src/usecases/requests.ts`、`src/usecases/substitute-holiday.ts`、`src/ui/LeavePanel.tsx` |
| UC-10 | P-04 従業員 | 自分の時間を確かめ、月を確定する | 勤務表で日ごとの時間と印を見て、月を確定する | C-01 から C-05、K-26、C-10、K-27、A-10、C-08 | V-03、V-09 | `src/ui/TimesheetPanel.tsx`、`src/ui/TimesheetDayList.tsx`、`src/ui/PreviousMonthNote.tsx`、`src/ui/PrintableTimesheet.tsx`、`src/domain/attendance-flags.ts`、`src/domain/partial-rest.ts`、`src/domain/attention-guide.ts`、`src/domain/work-intervals.ts`、`src/domain/night.ts`、`src/usecases/timesheet.ts`、`src/usecases/attendance.ts`、`src/ui/CalculationBasisList.tsx`、`src/domain/calculation-basis.ts`、`src/domain/tardiness.ts`、`src/usecases/absence-decision.ts`、`src/domain/absence-decision.ts`、`src/domain/flex-settlement.ts` |
| UC-11 | P-05 シフト・短時間 | スマートフォンで打刻し、夜勤も正しく数える | スマートフォンで打刻し、日をまたぐ勤務を勤務表で見る | A-01、C-04、K-25、K-26、F-10 | V-04、V-14 | `src/ui/PunchPanel.tsx`、`src/ui/punch-status.ts`、`src/ui/TimesheetPanel.tsx`、`src/domain/night.ts`、`src/usecases/notices.ts`、`src/domain/business-date.ts`、`src/ui/styles.css` |
| UC-12 | P-03 上長、P-05 シフト・短時間 | 日ごとのシフトを割り当てる | 店長がシフトのタブで、全員の1か月の表から人の足りない日と注意のある日を見つけ、セルを押して勤務パターンを選び、全員分をまとめて保存する | B-02、B-07、C-12、B-11 | V-19、V-37 | `src/ui/ShiftPanel.tsx`、`src/ui/ShiftTeamTable.tsx`、`src/ui/ShiftCellPicker.tsx`、`src/usecases/shift-team.ts`、`src/ui/ShiftBulkTools.tsx`、`src/usecases/shift-bulk.ts`、`src/usecases/shift-assignments.ts`、`src/domain/on-call.ts`、`src/domain/shift.ts`、`src/usecases/shifts.ts`、`src/domain/rest-interval.ts`、`src/usecases/unrested-leave.ts` |
| UC-13 | P-06 フレックス・裁量 | 自分の働きすぎに気づく | 勤務表と知らせで、法定外と36協定の予告、週40時間と月80時間を見る。月80時間を超えた月は、医師の面接指導を申し出る | B-03、B-04、F-02、F-13、C-07、C-13 | V-05、V-25 | `src/ui/TimesheetPanel.tsx`、`src/domain/rest-interval.ts`、`src/ui/Notices.tsx`、`src/ui/notice-items.ts`、`src/domain/work-time.ts`、`src/usecases/overtime.ts`、`src/usecases/notices.ts`、`src/ui/HealthInterviewPanel.tsx`、`src/ui/useRepeatedSubmit.ts`、`src/domain/health-interview.ts`、`src/usecases/health-interview.ts`、`src/domain/health-measure.ts`、`src/usecases/health-measure.ts` |
| UC-14 | P-07 監査 | 誰がいつ何をしたかを追う | 監査ログのタブで期間と人で探し、CSVで書き出す。会社のルールの変更だけに絞り、理由と承認を見る | I-01 から I-03、I-07、I-05 | V-11、V-27 | `src/ui/AuditPanel.tsx`、`src/ui/ChangeNoteFields.tsx`、`src/domain/rule-change.ts`、`src/domain/audit-log.ts`、`src/usecases/audit.ts`、`src/usecases/audit-view.ts`、`src/usecases/correction-ranking.ts`、`src/ui/PersonTimesheet.tsx` |
| UC-15 | P-08 システム管理者 | データを失わないよう控え、戻す | データ管理のタブでJSONを書き出し、読み込んで戻す | K-02、K-05、K-13、K-30 | V-13、V-27、V-28、V-34 | `src/ui/DataPanel.tsx`、`src/usecases/data-management.ts`、`src/data/backup.ts`、`src/usecases/auth.ts` |
| UC-16 | P-08 システム管理者 | アカウントを配り、守る | 従業員を登録してパスワードを発行し、本人が最初のログインで自分のパスワードに決め直す。違うパスワードでは入れない | J-03 から J-07、K-29、K-31 | V-02、V-12 | `src/ui/LoginPanel.tsx`、`src/ui/AutoLogoutForm.tsx`、`src/domain/login-lock.ts`、`src/ui/PasswordPanel.tsx`、`src/ui/FirstPasswordPanel.tsx`、`src/ui/session.ts`、`src/domain/credential.ts`、`src/domain/role.ts`、`src/domain/visibility.ts`、`src/usecases/auth.ts` |
| UC-17 | P-09 財務部門 | 勤怠の集計を受け取り、給与計算に使う | 人事から給与向けのCSVを受け取るか、給与の担当の権限で自分で書き出し、列と未確定の印を確かめて給与ソフトに読み込む | G-04、G-08、K-32 | V-39 | `src/usecases/payroll.ts`、`src/usecases/csv.ts`、`src/domain/monthly-record.ts`、`src/domain/role.ts` |
| UC-18 | P-10 導入する担当 | 自社のデータで使い始める | 何も無いブラウザの「自社で始める」で、会社の名前と最初のシステム管理者を登録するとそのまま入り、画面の上の「はじめの登録」の順に、勤務形態、休日、36協定、締め日、従業員、仮のパスワードを入れる。試しのデータで試した後は「データを消して自社で始める」で始め直す | K-01、K-26 | V-40 | `src/ui/StartPanel.tsx`、`src/ui/SetupSteps.tsx`、`src/ui/LoginPanel.tsx`、`src/ui/DataPanel.tsx`、`src/usecases/data-management.ts`、`src/usecases/employees.ts`、`src/usecases/settings.ts` |

## 全部に影響する場所

ここに当たる変更は、すべてのユースケースに影響ありとします。画面の土台、計算の土台、保存、試しのデータ、e2e の共通の手順、依存するパッケージ、多くの画面で使う部品（表示の形、書き出し、誤りの出し方、版、版の切り替え）です。

- `src/ui/App.tsx`
- `src/ui/date-input.ts`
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
- `src/ui/useMediaQuery.ts`
- `src/ui/LongHint.tsx`
- `src/ui/MonthPicker.tsx`
- `src/ui/OutOfScope.tsx`
- `src/ui/download.ts`
- `src/ui/ConfirmBox.tsx`
- `src/ui/field-error.ts`
- `src/ui/focus-in-view.ts`
- `src/ui/press-guard.ts`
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
