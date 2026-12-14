# 実証版の仮置きの洗い出し

リポジトリに残る「暫定」「仮」「AIの判断による暫定案」などの仮置きを洗い出し、1件ずつ扱いを決めた一覧です。
出どころはオーナーの指示（2026-12-14 08:17）「当面は実証版ですが、実証版としての仮置きは最低限として下さい。」です。

## 目次

- [数](#数)
- [分け方](#分け方)
- [調べた範囲](#調べた範囲)
- [一覧](#一覧)
- [製品企画への質問](#製品企画への質問)
- [仮置きではなかったもの](#仮置きではなかったもの)

## 数

- **洗い出した数**：121件
- **Aで確定した数**：106件
- **Aのうち残したもの**：5件。法令の解釈を一次資料で確かめられていない1点（変形期間の端の週の按分）で、書き方を「一次資料で確かめていない解釈」にそろえた
- **Bで残した数**：7件。どれも質問中か、オーナーの承認待ち。新しい質問は無い
- **Cにした数**：3件
- **ふるまいを変えたもの**：1件。勤務形態が見つからない時の勤務形態の名前を「固定時間（仮）」から「固定時間（既定）」にした。計算は変えていない

## 分け方

- **A**：開発の中で決めてよいもの。設計、実装の作り、画面の細部、テストのやり方など、オーナーの役割に関わらないもの。AIが決め、確定の書き方にした
  - 業務要件の回答（[0045](../records/decisions/0045-business-requirements-answers.md)）や法令、通達で決まっていたものは、その根拠を書いた
  - 年末の範囲の外のものは、「後で作る」ではなく範囲の事実として書いた
- **B**：製品企画（オーナー）が決めるもの。利用者から見える仕様の選択で、要件から決まらないもの。変えずに残した
- **C**：実証版の仕組み（LocalStorage、ブラウザの時計、サーバーが無いこと、公開の場で試すこと）からくる制約。仮置きではないので「実証版の制約」と書き、「暫定」は使わない

## 調べた範囲

- **場所**：src、docs/requirements、docs/manual、docs/design、docs/compliance、docs/security、public
- **言葉**：暫定、仮置き、仮の、（仮）、仮に、仮で、製品企画に確かめ、AIの判断による、後で作る、確かめてから
- **除いたもの**：docs/records と docs/plan は変えない決まりのため。準拠とセキュリティの確認の結果（audits、exercises）は、その日の結果の記録のため。テストのファイルは本体と同じ中身なので、本体の行で扱った

## 一覧

| 場所 | 内容 | 分類 | やったこと |
| --- | --- | --- | --- |
| src/ui/session.ts | タブを閉じるとログアウトする | A | 確定の書き方にした。簡素なログインの作り方はAIが決める（0045） |
| src/usecases/employees.ts | 人事・労務とシステム管理者が従業員を登録と変更をでき、削除はせず退職日で扱う | A | 確定の書き方にした |
| src/usecases/employees.ts | システム管理者の権限を付け外しできるのはシステム管理者だけ | A | 確定の書き方にした |
| src/usecases/employees.ts | 従業員番号は英数字とハイフンだけ | A | 確定の書き方にした |
| src/usecases/employees.ts | 勤務形態の適用日は締めの期間の初日に限る | A | 確定の書き方にし、AC-B11 を添えた |
| src/usecases/employees.ts | パスワードはCSVに入れず、システム管理者が発行する | A | 確定の書き方にした |
| src/usecases/employees.ts | CSVの勤務形態の列は最初の勤務形態 | A | 確定の書き方にした |
| src/usecases/csv.ts | CSVの文字コードはUTF-8 | A | 確定の書き方にした |
| src/usecases/payroll.ts | 給与計算ソフトごとの形式（G-05）は後に回す | A | 「年末の範囲の外」と範囲の事実として書いた |
| src/usecases/auth.ts | パスワードの長さの下限（8文字） | A | 確定の書き方にした |
| src/usecases/auth.ts | 入社日の前はログインできる（準備のため） | A | 確定の書き方にした |
| src/usecases/auth.ts | 空で始めた時の最初の管理者の所属と勤務形態 | A | 確定の書き方にした |
| src/usecases/timesheet.ts | 勤務形態が見つからない時は9時から18時の固定時間で計算する | A | 確定の書き方にし、起きる場面（読み込んだデータの欠けなど）を書いた |
| src/usecases/timesheet.ts | その時の勤務形態の名前「固定時間（仮）」 | A | 名前を「固定時間（既定）」にした。テストの名前も合わせた。**ふるまいの変更（表示の名前だけ）** |
| src/usecases/work-styles.ts | 人事・労務とシステム管理者が勤務形態を登録と変更をでき、削除はしない | A | 確定の書き方にし、理由を添えた |
| src/usecases/overtime.ts | 月末の見込みで、シフトの人も会社のカレンダーで出勤日を数える | A | 確定の書き方にし、理由（見込みは目安で、先の割り当てが無いことが多い）を添えた |
| src/usecases/shifts.ts | シフトを割り当てられる人 | A | 確定の書き方にした |
| src/usecases/notices.ts | 打刻漏れの知らせは今月と前の月の分だけを見る | A | 確定の書き方にし、理由を添えた |
| src/domain/shift.ts | シフトの人の休日は会社の暦で決める | A | 確定の書き方にした |
| src/domain/shift.ts | 変形の人の割り当ての無い日は、所定0として計算する | A | 確定の書き方にした |
| src/domain/monthly-close.ts | 上長は確定を差し戻せる | A | 確定の書き方にした |
| src/domain/monthly-close.ts | 締めを解除すると未確定に戻る | A | 確定の書き方にした |
| src/usecases/leave.ts | 種類の無い古い休暇の申請は年休の全日として扱う | A | 確定の書き方にし、理由（種類を足す前のデータ）を添えた |
| src/domain/closing.ts | 20日締めなら前の月の21日からその月の20日をその月の分とする | A | 締め日のある月の分とする一般的な数え方として確定にした |
| src/domain/time-calculation.ts | 打刻漏れとする24時間 | A | 確定の書き方にした |
| src/domain/time-calculation.ts | 計算の基準は AC-C01〜AC-C18 による | A | 確定の書き方にした |
| src/domain/time-calculation.ts | 変形期間の端の週の按分 | A（残す） | 「一次資料で確かめていない解釈」と書き直した。労働局の資料をもう一度読んだが、端の週の数え方は無かった。ふるまいは変えていない |
| src/domain/attendance-flags.ts | 長時間の印の16時間 | A | 確定の書き方にした |
| src/domain/attendance-flags.ts | 乖離の印の30分 | A | 確定の書き方にした |
| src/domain/overtime-agreement.ts | 4月起算で法令の上限いっぱいの協定とする | A | 会社ごとの協定の設定（F-05）が年末の範囲の外であることを書いて確定にした |
| src/domain/overtime-agreement.ts | 上限の8割で予告する | A | 業務要件の回答（0045）で確定済みだったので、そう書いた |
| src/domain/overtime-agreement.ts | 月末の見込みの出し方 | A | 確定の書き方にした |
| src/domain/role.ts | 上限超過の知らせを受ける経営者 | A | 業務要件の回答（0045）で確定済みだったので、そう書いた |
| src/domain/credential.ts | LocalStorage のため、ブラウザを触れる人には書き換えられる | C | 「実証版の制約：」の書き方にそろえた |
| src/domain/punch.ts | 打刻の時刻はブラウザの時計による | C | 「実証版の制約：」の書き方にそろえた |
| src/domain/employee.ts | 代理承認者は上長ごとに1人 | A | 業務要件の回答（0045）で確定済みだったので、そう書いた |
| src/domain/employee.ts | 1つの期間の中では勤務形態を変えない | A | 確定の書き方にし、AC-B11 を添えた |
| src/domain/leave.ts | 年の所定労働日数で比例付与を決める人は扱わない | A | 「年末の範囲の外（L-14）」と範囲の事実として書いた |
| src/domain/leave.ts | 足した先の月にその日が無い時は月の末日にする | A | 民法第143条第2項の扱いなので、根拠を書いて確定にした |
| src/domain/leave.ts | 出勤率8割を満たすものとして付与する | A | 法令より少なく付与しない側として確定にし、判定は追加機能の候補と書いた |
| src/domain/leave.ts | 年5日の知らせを期限の3か月前から出す | A | 確定の書き方にし、理由（時季指定で取らせる時間を残す）を添えた |
| src/domain/approval.ts | 承認は1段階 | A | 業務要件の回答（0045）で確定済みだったので、そう書いた |
| src/domain/approval.ts | 上長の不在の設定を持たない | B | 質問中と書いた。2026-12-14 の受け入れ確認のやり直しで、AIの判断で決めた（オーナーの方針 2026-12-14：使う場面があるかで決め、制約は少なくする）。代理承認者はいつでも承認できる（AC-D02） |
| src/domain/work-time.ts | 日をまたぐ勤務は出勤した日の勤務とする | A | 昭63.1.1 基発1号の継続勤務の扱いなので、根拠を書いて確定にした |
| src/domain/work-style.ts | 空で始めた時のシフトの勤務パターン | A | 確定の書き方にした |
| src/domain/work-style.ts | 空で始めた時の勤務形態の所定の時間 | A | 確定の書き方にした |
| src/domain/company-settings.ts | 使い始めた日より前に終わった年5日の期間は判定しない | A | 確定の書き方にした |
| src/domain/company-settings.ts | 設定が無い時の休日の決まり | A | 確定の書き方にした |
| src/domain/company-settings.ts | 初めから置く特別休暇 | A | 確定の書き方にした |
| docs/requirements/acceptance-criteria.md | 冒頭の「状態は暫定」 | A | 「確定」にし、基準はAIが決め、質問中の点はその注に書くとした |
| docs/requirements/acceptance-criteria.md | 打刻漏れの24時間（AC-C14） | A | 確定の書き方にした |
| docs/requirements/acceptance-criteria.md | 「実証版は出勤率を計算せず」 | A | 「年末の範囲では」と範囲の事実として書いた |
| docs/requirements/acceptance-criteria.md | 年5日の知らせの時期と、消えた日数を管理簿に出すこと | A | 確定の書き方にし、3か月前の理由を添えた |
| docs/requirements/acceptance-criteria.md | 年休の残りを2つ並べて出すこと（AC-E28） | A | 製品企画の答え（2026-12-14、提案どおり）で確定した |
| docs/requirements/acceptance-criteria.md | 年休を取った日の出勤率は出典で確かめてから足す | A | 出勤率の判定を作る時に確かめる、と範囲に結び付けた |
| docs/requirements/acceptance-criteria.md | AC-B11 の「（暫定）」 | A | 外した |
| docs/requirements/acceptance-criteria.md | 適用日、祝日の範囲、曜日の決まり（AC-H14） | A | 確定の書き方にし、適用日を期間の初日に限る理由を添えた |
| docs/requirements/acceptance-criteria.md | 36協定の知らせの8割 | A | 業務要件の回答（0045）で確定済みだったので、そう書いた |
| docs/requirements/acceptance-criteria.md | AC-F14（フレックスは清算期間の法定外で数える） | A | 厚生労働省のフレックスの説明（S-11）で確かめ、確定にした |
| docs/requirements/acceptance-criteria.md | 前の月の36協定の知らせを締めるまで出す（AC-F17） | A | 確定の書き方にし、理由を添えた |
| docs/requirements/acceptance-criteria.md | 月80時間超を上長に出さない（AC-F07） | A | 36協定の画面は確定の書き方にした。状況の一覧で上長に出すかは質問中と書いた |
| docs/requirements/acceptance-criteria.md | AC-G05 のどちらの月の分とするか | A | 締め日のある月の分として確定にした |
| docs/requirements/acceptance-criteria.md | CSVの列と時間の書き方 | A | 確定の書き方にし、汎用の形式（0045）と書いた |
| docs/requirements/acceptance-criteria.md | 在籍をその月の分の期間で見ること | A | 確定の書き方にした |
| docs/requirements/acceptance-criteria.md | AC-G07、AC-G09 | A | 確定の書き方にした |
| docs/requirements/acceptance-criteria.md | 締めた月がある間は締め日を変えない | A | 確定の書き方にした |
| docs/requirements/acceptance-criteria.md | 年末の候補の基準の、法令に定めが無い数字 | A | 確定の書き方にした |
| docs/requirements/acceptance-criteria.md | AC-B23 の「（暫定）」 | A（残す） | 「一次資料で確かめていない解釈」と書き直した |
| docs/requirements/acceptance-criteria.md | 週の所定日数と時間を勤務形態に持たせる | A | 確定の書き方にした |
| docs/requirements/acceptance-criteria.md | 時間単位の年休の1日の時間と年5日 | A | 法令の上限の5日で扱い、会社ごとの日数の設定は持たないと確定にした |
| docs/requirements/acceptance-criteria.md | 36協定の見込みの出し方 | A | 確定の書き方にした |
| docs/requirements/acceptance-criteria.md | フレックスの総枠の端数（確かめが要る点） | A | 確定の書き方にした |
| docs/requirements/acceptance-criteria.md | 年5日の知らせの時期（確かめが要る点） | A | 確定の書き方にした |
| docs/compliance/legal-matrix.md | L-04 の見込みの出し方 | A | 確定の書き方にした |
| docs/compliance/legal-matrix.md | L-13 の期間の端の週の按分 | A（残す） | 「一次資料で確かめていない解釈」と書き直した |
| docs/compliance/legal-matrix.md | L-14 の年の所定労働日数で決める人 | A | 「年末の範囲の外」と書いた |
| docs/compliance/legal-matrix.md | L-20 の使い始める前の月のCSV | A | 確定の書き方にした |
| docs/compliance/legal-matrix.md | 解釈が要る点：フレックスの総枠の分未満 | A | 確定の書き方にした |
| docs/compliance/legal-matrix.md | 解釈が要る点：出勤率8割 | A | 法令より少なく付与しない側として確定にした |
| docs/compliance/legal-matrix.md | 解釈が要る点：年5日の知らせの時期 | A | 確定の書き方にし、理由を添えた |
| docs/compliance/legal-matrix.md | 解釈が要る点：使い始める前の期間 | A | 確定の書き方にした |
| docs/compliance/legal-matrix.md | 解釈が要る点：経営者への知らせ | A | 経営者に知らせることは0045、権限で選ぶことはAIの判断と分けて書いた |
| docs/compliance/legal-matrix.md | 解釈が要る点：使い始める前の月の時間 | A | 確定の書き方にした |
| docs/compliance/legal-matrix.md | 解釈が要る点：前の月の36協定の知らせ | A | 確定の書き方にした |
| docs/compliance/legal-matrix.md | 解釈が要る点：使い始める前の月のCSV | A | 確定の書き方にした |
| docs/compliance/legal-matrix.md | 解釈が要る点：年休を取った日の出勤率 | A | 出勤率の判定を作る時に確かめる、と範囲に結び付けた |
| docs/compliance/legal-matrix.md | 解釈が要る点：労働者名簿を持たない | C | 公開の場で試すためブラウザに置かない点を「実証版の制約：」と書いた |
| docs/compliance/legal-matrix.md | 解釈が要る点：監査ログの読み込み | A | 確定の書き方にした |
| docs/compliance/legal-matrix.md | 解釈が要る点：打刻漏れとする時間 | A | 確定の書き方にした |
| docs/compliance/legal-matrix.md | 解釈が要る点：知らせる上長 | A | 確定の書き方にした |
| docs/compliance/legal-matrix.md | 解釈が要る点：退職した人 | A | 確定の書き方にした |
| docs/compliance/legal-matrix.md | 解釈が要る点：乖離の印と長時間の印 | A | 確定の書き方にした |
| docs/compliance/legal-matrix.md | 解釈が要る点：フレックスの清算期間の起算日 | A | 36協定の1か月（製品企画の答え）とそろえるAIの判断として確定にした |
| docs/compliance/legal-matrix.md | 解釈が要る点：裁量労働の所定休日 | A | S-31 の休日の扱いに合わせると理由を書いて確定にした |
| docs/compliance/README.md | 手順と頻度 | A | 確定の書き方にした |
| docs/requirements/README.md | 画面、受け入れ基準、試しのデータ | A | 確定の書き方にした |
| docs/requirements/business-flow.md | 冒頭の「状態は暫定」 | A | 0045 に合わせた確定にした |
| docs/requirements/requirements-list.md | 冒頭の「状態は暫定」 | A | 0045 を根拠に確定にした。範囲の候補はオーナーが決めると残した |
| docs/requirements/screens.md | 冒頭の「案」と「状態は暫定」 | A | 0045 に合わせた確定にした |
| docs/requirements/test-data.md | 冒頭の「状態は暫定」 | A | 確定にし、基準を変えた時に合わせて直すとした |
| docs/requirements/test-data.md | 年5日の知らせの時期 | A | 期限の3か月前と書いた |
| docs/requirements/personas.md | 冒頭の「状態は暫定」 | A | 確定にした。オーナーの指摘があれば直す |
| docs/requirements/feature-priority.md | 評価の軸、点、重み、線の引き方 | A | 確定の書き方にした |
| docs/requirements/feature-priority.md | 追加機能に使う日数 | A | 確定の書き方にした |
| docs/requirements/product-concept.md | 「このやり方」の解釈 | A | AIの判断と書いた。コンセプトは製品企画が案5に決めている |
| docs/design/architecture.md | 前提の業務要件の状態 | A | 0045 を根拠に確定にした |
| docs/design/architecture.md | 規模（0009 で暫定） | A | 1社の自社利用は0045で確定、人数は要件 K-01 と書き、保存の目安を実証版の制約として添えた |
| docs/design/architecture.md | 簡素なログインの作り方 | A | 確定の書き方にした |
| docs/design/calculation-foundation.md | 冒頭の「状態は暫定」と「それまで実装はしません」 | A | この設計のとおり B-07 と D-09 を作ったので確定にした |
| docs/design/calculation-foundation.md | 変形期間の端の週 | A（残す） | 「一次資料で確かめていない解釈」と書き直した |
| docs/design/calculation-foundation.md | 振替の週の休日（4週4日は扱わない） | A | 「年末の範囲では」と範囲の事実として書いた |
| docs/design/calculation-foundation-expected.md | 按分は暫定 | A（残す） | 「一次資料で確かめていない解釈」と書き直した |
| docs/design/feature-candidates.md | 冒頭の「状態は暫定」 | A | 作る前の設計と書いた |
| docs/design/feature-candidate-tests.md | 冒頭の「状態は暫定」 | A | 作る前に決めたテストの一覧と書いた |
| docs/design/self-hosting-storage.md | 作る順番 | A | 確定の書き方にした |
| docs/acceptance/2026-12-14-2.md（AC-K03） | 容量が満ちた時のログインと知らせの文 | B | AIの判断で決めた（オーナーの方針 2026-12-14）。容量がいっぱいでもログインを通し、知らせの文を直した（AC-K03、AC-K14） |
| メインのチャットで質問中（AC-G08） | 未確定のまま書き出した給与向けのCSVの監査ログ | B | AIの判断で決めた（オーナーの方針 2026-12-14）。監査ログに残す（AC-G08） |
| メインのチャットで質問中（AC-F17） | 締めていない前の期間の月80時間超の知らせ | B | AIの判断で決めた（オーナーの方針 2026-12-14）。締めたかどうかによらず、期間が終わってから14日まで出す（AC-F17） |
| docs/acceptance/2026-12-14-2.md（AC-F07、M-01） | 状況の一覧で月80時間超を上長に出すか | B | AIの判断で決めた（オーナーの方針 2026-12-14）。健康の情報を守るため、人事・労務にだけ出す（AC-F07、AC-M01） |
| メインのチャットで質問中（アクセシビリティ Q-04） | キーボードだけの操作を要件にするか | B | AIの判断で決めた（オーナーの方針 2026-12-14）。要件 K-10 と基準 AC-K13 に足した |
| docs/requirements/requirements-list.md、release-scope.md、acceptance-criteria.md（年末の候補の基準） | 「候補」を年末の範囲に入れるか | B | オーナーが記録 0049 で承認した（[#178](https://github.com/goataka/kynt-ai/pull/178)）。範囲の文書は [#182](https://github.com/goataka/kynt-ai/pull/182) で直す |

## 製品企画への質問

新しい質問はありません。残る仮置きは、要件、法令、業務要件の回答で決まるか、開発の中で決められるものでした。
質問中のものはありません。最後の「上長の不在の設定」（AC-D02）は、2026-12-14 の受け入れ確認のやり直し（[2026-12-14-5](../acceptance/2026-12-14-5.md)）で、AIの判断で決めました。

次の5つは、オーナーの方針（2026-12-14：仕様の細部は製品企画に聞かず、使う場面があるかで決める。制約は少なくする。ただし法令上の制約と、健康などの個人の情報を守る制約は残す）で、AIの判断で決めました。

- **容量が満ちた時のログインと知らせの文**：容量がいっぱいでもログインを通し、知らせの文を直した（AC-K03、AC-K14）
- **未確定のまま書き出したCSVの監査ログ**：監査ログに残す（AC-G08）
- **締めていない前の期間の月80時間超の知らせ**：締めたかどうかによらず、期間が終わってから14日まで出す（AC-F17）
- **状況の一覧で月80時間超を上長に出すか**：出さない。人事・労務にだけ出す（AC-F07、AC-M01）
- **キーボードだけの操作を要件にするか**：要件にする（K-10、AC-K13）

## 仮置きではなかったもの

言葉は当たったが、仮置きではないので変えていないものです。数に入れていません。

- **src/usecases/requests.ts**：「仮の番号」は、まだ番号の無い申請を確かめるための一時的な番号
- **docs/manual/operations-guide.md**：「仮の管理者」は、JSONを読み込むために一時的に作る管理者の呼び名（4か所）
- **docs/requirements/questions.md**：「暫定案のとおり確定した」は、過去の回答の事実
- **docs/requirements/feature-priority.md、product-concept.md**：「仮置きは最低限」「実証版の仮置き」は、オーナーの言葉と、それを受けた方針
- **docs/security の README、checklist、threat-model**：「AIの判断による初版」は版の説明で、仮置きではない
- **src/ui/OutOfScope.tsx、src/domain/out-of-scope.ts、public/about**：「実証版の範囲の外」「後に回す」は、法令の対応表の範囲の分け方
