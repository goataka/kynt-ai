import { canHrIssuePasswordFor } from "../usecases/auth";
import type { DatePeriod } from "../domain/date-period";
import { CancelButton } from "./CancelButton";
import { dateInputMax } from "./date-input";
import { Disclosure } from "./Disclosure";
import {
  confirmedMonthCountOf,
  reopenedNoticeOf,
} from "../usecases/monthly-close";
import type { OtherEmployerHours } from "../domain/other-employer-hours";
import type { FixedTermContract } from "../domain/fixed-term-contract";
import {
  AbsenceKind,
  absenceKindLabels,
  type AbsencePeriod,
} from "../domain/absence";
import { useState, type FormEvent } from "react";
import { toBusinessDate } from "../domain/business-date";
import {
  driverVehicleLabels,
  employeeOn,
  SecondJobOrder,
  workStyleIdOn,
  type DriverVehicle,
  type Employee,
  type SecondJob,
  type ScheduledTransfer,
  type WorkStyleChange,
} from "../domain/employee";
import {
  weekdayNames,
  type HolidayWeekdays,
  type Weekday,
} from "../domain/calendar";
import { Role, roleLabels } from "../domain/role";
import { workStyleKindLabels } from "../domain/work-style";
import {
  canManageEmployees,
  EmployeeRuleError,
  importEmployees,
  saveEmployee,
  toEmployeeCsv,
  workStyleChangeFieldOf,
} from "../usecases/employees";
import { downloadCsv } from "./download";
import { errorMessageId, useFieldErrors } from "./field-error";
import { withField } from "../usecases/input-field";
import type { AppState, OnFailure } from "./useAppState";
import { OutOfScopeNote } from "./OutOfScope";
import { StatusMessage, useStatusMessage } from "./StatusMessage";
import { TableScroll } from "./TableScroll";
import { LongHint } from "./LongHint";

type Props = Readonly<{
  state: AppState;
  user: Employee;
  onError: (message: string | undefined) => void;
}>;

/** 従業員の管理を見られる人。要件 H-01、H-02、画面 S-13 */
export const canSeeEmployees = canManageEmployees;

const none = "";

/**
 * 新しい従業員の初めの値。入社日と勤務形態は空にして、選んでもらう。
 * 今日の日付や先頭の勤務形態を黙って入れると、前から勤める人やパートの年次有給休暇が誤って付くため（D-028）
 */
function blankEmployee(): Employee {
  return {
    id: "",
    name: "",
    department: "",
    managerId: undefined,
    delegateId: undefined,
    roles: ["employee"],
    hireDate: "",
    workStyleId: "",
  };
}

export function EmployeesPanel({ state, user, onError }: Props) {
  const today = toBusinessDate(state.dependencies.now());
  const { employees, workStyles } = state.dependencies.repositories;
  const everyone = employees.list();
  // 人数が多い会社でも、番号か氏名か所属で探せるようにする（使いやすさの採点 X-08、AC-K53）
  const [query, setQuery] = useState("");
  const words = query
    .trim()
    .split(/\s+/)
    .filter((w) => w !== "");
  const shown = everyone.filter((employee) =>
    words.every((word) =>
      [employee.id, employee.name, employee.department].some((field) =>
        field.includes(word),
      ),
    ),
  );
  const styles = workStyles.list();
  const [editing, setEditing] = useState<{
    employee: Employee;
    isNew: boolean;
  }>();
  const [status, setStatus] = useStatusMessage();
  const [csvStatus, setCsvStatus] = useStatusMessage();
  // 開くかどうかは最初に開いた時だけ決める。読み込みで人が増えても欄を閉じず、結果を見せたままにする
  const [csvOpenAtFirst] = useState(() => everyone.length <= 1);
  const styleName = (id: string) =>
    styles.find((style) => style.id === id)?.name ?? "未設定";

  const startNew = () => {
    setStatus(undefined);
    setEditing({
      employee: blankEmployee(),
      isNew: true,
    });
  };

  const importCsv = async (file: File | undefined) => {
    if (!file) return;
    setCsvStatus(undefined);
    const csv = await file.text();
    let result = { created: 0, updated: 0 };
    const message = state.run(() => {
      result = importEmployees(state.dependencies, user, csv);
    });
    onError(message);
    if (message === undefined) {
      setCsvStatus(
        `CSVから${result.created}人を登録し、${result.updated}人を変えました。${
          result.created > 0
            ? "18歳未満の人と自動車の運転の業務の人は、CSVでは入らないので、一覧の「変える」から印を付けてください。"
            : ""
        }`,
      );
    }
  };

  return (
    <section aria-labelledby="employees-heading">
      <h2 id="employees-heading">従業員の管理</h2>
      <div className="buttons">
        <button type="button" onClick={startNew}>
          新しい従業員を登録する
        </button>
      </div>
      <StatusMessage shown={status} />
      {editing && (
        <EmployeeForm
          key={editing.employee.id || "new"}
          initial={editing.employee}
          isNew={editing.isNew}
          everyone={everyone}
          styles={styles.map((style) => ({
            id: style.id,
            label: `${style.name}（${workStyleKindLabels[style.kind]}）`,
          }))}
          companyWeekdays={
            state.dependencies.repositories.settings.get().calendar
          }
          onCancel={() => setEditing(undefined)}
          onSave={(employee, onFailure, minorWithoutDate) => {
            const confirmedBefore = confirmedMonthCountOf(state.dependencies);
            const message = state.run(() => {
              // 18歳未満の印だけで日が空だと、年少者の制限が働かないのに働いて見えるので、保存しない（AC-K74）
              if (minorWithoutDate) {
                throw withField(
                  new EmployeeRuleError(
                    "18歳未満の人は、18歳になる日を入れてください。深夜業と時間外・休日労働の制限は、この日まで働きます。",
                  ),
                  "adultDate",
                );
              }
              saveEmployee(state.dependencies, user, employee);
            }, onFailure);
            onError(message);
            if (message === undefined) {
              setEditing(undefined);
              setStatus(
                editing.isNew
                  ? `${employee.id}を登録しました。${newEmployeePasswordNote(state, user, employee.id)}`
                  : `${employee.id}を変えました。${reopenedNoticeOf(confirmedBefore, confirmedMonthCountOf(state.dependencies))}`,
              );
            }
          }}
        />
      )}
      {/* 名前に「所属」を入れると、登録の欄の「所属」と取り違えるため、探せる項目は説明に書く */}
      <label>
        一覧を絞り込む
        <input
          type="search"
          value={query}
          aria-describedby="employee-query-hint"
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      <p className="hint" id="employee-query-hint">
        番号、氏名、所属のどれかの一部を入れます。
      </p>
      <p className="hint" aria-live="polite">
        {words.length === 0
          ? `${everyone.length}人`
          : `${everyone.length}人のうち${shown.length}人`}
      </p>
      <TableScroll label="従業員の一覧">
        <table>
          <caption>従業員の一覧</caption>
          <thead>
            <tr>
              <th>番号</th>
              <th>氏名</th>
              <th>所属</th>
              <th>上長</th>
              <th>代理承認者</th>
              <th>権限</th>
              <th>勤務形態</th>
              <th>入社日</th>
              <th>退職日</th>
              <th>変更</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((employee) => (
              <tr key={employee.id}>
                <td>{employee.id}</td>
                <td className="nowrap">{employee.name}</td>
                {/* 所属と日付とボタンは折り返さず、1文字ずつ縦に折れないようにする（使いやすさの採点 X-07） */}
                {/* 適用日を過ぎた異動は、新しい所属と上長で出す。先の異動は日付と行き先を添える（要件 H-06） */}
                <td className="nowrap">
                  {employeeOn(employee, today).department}
                  {employee.transfer !== undefined &&
                    today < employee.transfer.effectiveDate && (
                      <span className="hint">
                        （{employee.transfer.effectiveDate}から
                        {employee.transfer.department}）
                      </span>
                    )}
                </td>
                <td>{employeeOn(employee, today).managerId ?? ""}</td>
                <td>{employee.delegateId ?? ""}</td>
                <td>
                  {employee.roles.map((role) => roleLabels[role]).join("、")}
                </td>
                <td>
                  {styleName(
                    workStyleIdOn(
                      employee,
                      toBusinessDate(state.dependencies.now()),
                    ),
                  )}
                </td>
                <td className="nowrap">{employee.hireDate}</td>
                <td className="nowrap">{employee.retireDate ?? ""}</td>
                <td>
                  {/* 行の番号を見える文字で繰り返さず、読み上げではどの人かが分かるようにする（X-08） */}
                  <button
                    type="button"
                    className="nowrap"
                    aria-label={`${employee.id}を変える`}
                    onClick={() => {
                      setStatus(undefined);
                      setEditing({ employee, isNew: false });
                    }}
                  >
                    変える
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>
      {/*
       * CSV は年に数回の道具なので、毎日使う一覧の下にたたむ。登録が1人以下の初めの時は、まとめて入れられるよう開いておく。AC-K87
       * 読み込んだ結果は、押した所の近くに出す
       */}
      <details className="agreement-view" open={csvOpenAtFirst}>
        <summary>CSVで書き出す、読み込む</summary>
        <div className="buttons">
          <button
            type="button"
            onClick={() =>
              downloadCsv("kynt-ai-employees.csv", toEmployeeCsv(everyone))
            }
          >
            従業員をCSVで書き出す
          </button>
        </div>
        <label>
          従業員のCSVを読み込む
          <input
            type="file"
            accept=".csv,text/csv"
            onChange={(event) => void importCsv(event.target.files?.[0])}
          />
        </label>
        <LongHint summary="書き出したCSVをひな形に使えます。18歳未満と運転の業務の印はCSVに入らないので、読み込んだ後に一人ずつ付けます。">
          権限は「;」で区切ります。パスワードはCSVに入れず、パスワードの画面で発行します。従業員の役割だけの人は人事・労務も、ほかの人はシステム管理者が発行します。
        </LongHint>
        <StatusMessage shown={csvStatus} />
      </details>
      <OutOfScopeNote id="L-24" />
    </section>
  );
}

type FormProps = Readonly<{
  initial: Employee;
  isNew: boolean;
  everyone: readonly Employee[];
  styles: readonly { id: string; label: string }[];
  /** 人ごとの休日の曜日を決め始める時の、初めの曜日 */
  companyWeekdays: HolidayWeekdays;
  onCancel: () => void;
  /** onFailure で、誤りのある欄を受け取る。minorWithoutDate は、18歳未満の印があり18歳になる日が空の時 */
  onSave: (
    employee: Employee,
    onFailure: OnFailure,
    minorWithoutDate: boolean,
  ) => void;
}>;

function EmployeeForm({
  initial,
  isNew,
  everyone,
  styles,
  companyWeekdays,
  onCancel,
  onSave,
}: FormProps) {
  const [employee, setEmployee] = useState(initial);
  const { record, fieldProps, isInvalid } = useFieldErrors();
  const [minor, setMinor] = useState(initial.adultDate !== undefined);
  const others = everyone.filter(({ id }) => id !== initial.id);
  const update = (change: Partial<Employee>) =>
    setEmployee((current) => ({ ...current, ...change }));
  const optional = (value: string) => (value === none ? undefined : value);
  /** 人数の欄。空は0人。整数でない値はそのまま渡し、保存の時に理由を出す */
  const countOf = (value: string) => (value === "" ? 0 : Number(value));
  const toggleRole = (role: Role, on: boolean) =>
    update({
      roles: on
        ? [...employee.roles, role]
        : employee.roles.filter((current) => current !== role),
    });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSave(
      { ...employee, id: employee.id.trim() },
      record(),
      minor && employee.adultDate === undefined,
    );
  };

  return (
    <form onSubmit={submit}>
      <fieldset>
        <legend>
          {isNew ? "新しい従業員" : `${initial.id} ${initial.name}を変える`}
        </legend>
        <label>
          従業員の番号（必須）
          <input
            value={employee.id}
            disabled={!isNew}
            aria-required="true"
            onChange={(event) => update({ id: event.target.value })}
            {...fieldProps("id", { hint: "employee-id-hint" })}
          />
        </label>
        <p className="hint" id="employee-id-hint">
          英数字とハイフンで20文字まで。例：E012。ログインの従業員番号になり、後から変えられません。
        </p>
        <label>
          従業員の氏名（必須）
          <input
            value={employee.name}
            aria-required="true"
            onChange={(event) => update({ name: event.target.value })}
            {...fieldProps("name")}
          />
        </label>
        <label>
          所属
          <input
            value={employee.department}
            onChange={(event) => update({ department: event.target.value })}
          />
        </label>
        <label>
          直属の上長
          <select
            value={employee.managerId ?? none}
            onChange={(event) =>
              update({ managerId: optional(event.target.value) })
            }
            {...fieldProps("managerId")}
          >
            <option value={none}>なし</option>
            {others.map((other) => (
              <option key={other.id} value={other.id}>
                {other.id} {other.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          代理承認者（この人が上長の時に代わりに承認する人）
          <select
            value={employee.delegateId ?? none}
            onChange={(event) =>
              update({ delegateId: optional(event.target.value) })
            }
            {...fieldProps("delegateId")}
          >
            <option value={none}>なし</option>
            {others.map((other) => (
              <option key={other.id} value={other.id}>
                {other.id} {other.name}
              </option>
            ))}
          </select>
        </label>
        <Disclosure
          summary="異動と代理承認の期間（異動の予定がある人、代理承認者に期間がある人）"
          filled={
            employee.transfer !== undefined ||
            employee.delegatePeriod !== undefined
          }
          invalid={isInvalid("transfer") || isInvalid("delegatePeriod")}
        >
          <TransferFields
            transfer={employee.transfer}
            others={others}
            onChange={(transfer) => update({ transfer })}
            fieldProps={fieldProps}
          />
          <DelegatePeriodFields
            period={employee.delegatePeriod}
            onChange={(delegatePeriod) => update({ delegatePeriod })}
            fieldProps={fieldProps("delegatePeriod")}
          />
        </Disclosure>
        {/* チェックボックスには枠が出ないため、誤りの時は囲みを太い枠にする */}
        <fieldset className={isInvalid("roles") ? "invalid-entry" : undefined}>
          <legend>権限（1つ以上）</legend>
          {Object.values(Role).map((role) => (
            <label key={role}>
              <input
                type="checkbox"
                checked={employee.roles.includes(role)}
                onChange={(event) => toggleRole(role, event.target.checked)}
                {...fieldProps("roles")}
              />
              {roleLabels[role]}
            </label>
          ))}
        </fieldset>
        <label>
          最初の勤務形態（必須）
          <select
            aria-required="true"
            value={employee.workStyleId}
            onChange={(event) => update({ workStyleId: event.target.value })}
            {...fieldProps("workStyleId")}
          >
            {employee.workStyleId === "" && (
              <option value="">選んでください</option>
            )}
            {styles.map((style) => (
              <option key={style.id} value={style.id}>
                {style.label}
              </option>
            ))}
          </select>
        </label>
        <WorkStyleChanges
          changes={employee.workStyleChanges ?? []}
          styles={styles}
          onChange={(workStyleChanges) => update({ workStyleChanges })}
          isInvalid={(from) => isInvalid(workStyleChangeFieldOf(from))}
        />
        <label>
          入社日（必須）
          <input
            type="date"
            max={dateInputMax}
            aria-required="true"
            value={employee.hireDate}
            onChange={(event) => update({ hireDate: event.target.value })}
            {...fieldProps("hireDate")}
          />
        </label>
        <label>
          退職日（無ければ空）
          <input
            type="date"
            max={dateInputMax}
            value={employee.retireDate ?? ""}
            onChange={(event) =>
              update({ retireDate: optional(event.target.value) })
            }
            {...fieldProps("retireDate")}
          />
        </label>
        <Disclosure
          summary="雇用と保険（社会保険に入っていない短時間の人、有期の契約の人）"
          filled={
            employee.shortTimeUninsured === true ||
            employee.fixedTermContract !== undefined
          }
          invalid={isInvalid("fixedTermContract")}
        >
          <label>
            <input
              type="checkbox"
              checked={employee.shortTimeUninsured === true}
              onChange={(event) =>
                update({
                  shortTimeUninsured: event.target.checked || undefined,
                })
              }
              aria-describedby="short-time-uninsured-hint"
            />
            社会保険に入っていない短時間の人
          </label>
          <p id="short-time-uninsured-hint" className="hint">
            パートやアルバイトで、健康保険と厚生年金保険に入っていない人に付けます。実際の労働時間が2か月続けて週20時間以上（1か月の時間を12分の52で割る）になると、本人と人事・労務に、3か月目の初日から加入の対象になる見込みを知らせます。雇用の期間、学生か、会社の規模の要件は、会社で確かめてください。
          </p>
          <FixedTermContractFields
            contract={employee.fixedTermContract}
            onChange={(fixedTermContract) => update({ fixedTermContract })}
            fieldProps={fieldProps("fixedTermContract", {
              hint: "fixed-term-contract-hint",
            })}
          />
        </Disclosure>
        <label>
          <input
            type="checkbox"
            checked={employee.driver === true}
            onChange={(event) =>
              update(
                event.target.checked
                  ? { driver: true }
                  : { driver: undefined, driverVehicle: undefined },
              )
            }
            aria-describedby="driver-hint"
          />
          自動車の運転の業務
        </label>
        {employee.driver === true && (
          <label>
            運転する車
            <select
              value={employee.driverVehicle ?? ""}
              onChange={(event) =>
                update({
                  driverVehicle:
                    event.target.value === ""
                      ? undefined
                      : (event.target.value as DriverVehicle),
                })
              }
              aria-describedby="driver-vehicle-hint"
            >
              <option value="">選ばない</option>
              {(Object.keys(driverVehicleLabels) as DriverVehicle[]).map(
                (vehicle) => (
                  <option key={vehicle} value={vehicle}>
                    {driverVehicleLabels[vehicle]}
                  </option>
                ),
              )}
            </select>
          </label>
        )}
        {employee.driver === true && (
          <p id="driver-vehicle-hint" className="hint">
            改善基準告示は車の種類で基準が違います。トラックを選ぶと、勤務表で1日の拘束時間、休息期間、1か月の拘束時間を見ます。バスとタクシーの運転者の基準には、まだ対応していません。
          </p>
        )}
        <p id="driver-hint" className="hint">
          トラック、バス、タクシーなどの運転の業務に就く人は、36協定の特別条項の年の上限を、運転の業務の上限（960時間まで）で見ます。休日労働を含む月100時間未満と、2から6か月の平均80時間以内と、月45時間を超えるのは年6か月までは当てはめません。年の上限は、36協定のタブの「運転の業務の人の、特別条項の年の上限」で見ます。初めは法令の上限の960時間です。
        </p>
        <Disclosure
          summary="ほかの勤め先、災害の復旧、人ごとの休日の曜日、副業（当てはまる人）"
          filled={
            (employee.otherEmployerHours ?? []).length > 0 ||
            (employee.disasterRecoveryPeriods ?? []).length > 0 ||
            employee.holidayWeekdays !== undefined ||
            employee.secondJob !== undefined
          }
          invalid={
            isInvalid("otherEmployerHours") ||
            isInvalid("disasterRecoveryPeriods") ||
            isInvalid("holidayWeekdays") ||
            isInvalid("secondJob")
          }
        >
          <OtherEmployerHoursFields
            list={employee.otherEmployerHours ?? []}
            onChange={(list) =>
              update({
                otherEmployerHours: list.length === 0 ? undefined : list,
              })
            }
            fieldProps={fieldProps("otherEmployerHours", {
              hint: "other-employer-hours-hint",
            })}
          />
          <DisasterRecoveryFields
            periods={employee.disasterRecoveryPeriods ?? []}
            onChange={(periods) =>
              update({
                disasterRecoveryPeriods:
                  periods.length === 0 ? undefined : periods,
              })
            }
            fieldProps={fieldProps("disasterRecoveryPeriods", {
              hint: "disaster-recovery-hint",
            })}
          />
          <HolidayWeekdaysFields
            own={employee.holidayWeekdays}
            companyWeekdays={companyWeekdays}
            onChange={(holidayWeekdays) => update({ holidayWeekdays })}
            fieldProps={fieldProps("holidayWeekdays", {
              hint: "holiday-weekdays-hint",
            })}
          />
          <SecondJobFields
            job={employee.secondJob}
            onChange={(secondJob) => update({ secondJob })}
            fieldProps={fieldProps("secondJob", { hint: "second-job-hint" })}
          />
        </Disclosure>
        {/* 18歳未満かは、入れ忘れると深夜や休日の注意が働かないので、閉じずに印で答えてもらう（AC-K74） */}
        <label>
          <input
            type="checkbox"
            checked={minor}
            onChange={(event) => {
              setMinor(event.target.checked);
              if (!event.target.checked) update({ adultDate: undefined });
            }}
          />
          18歳未満の人
        </label>
        {minor && (
          <label>
            18歳になる日（18歳になったら空にし、印を外す）
            <input
              type="date"
              max={dateInputMax}
              value={employee.adultDate ?? ""}
              onChange={(event) =>
                update({ adultDate: optional(event.target.value) })
              }
              {...fieldProps("adultDate")}
            />
          </label>
        )}
        <Disclosure
          summary="家族の休暇の対象（小学校3年生までの子や、要介護状態の家族がいる人）"
          filled={
            (employee.childCareCount ?? 0) > 0 ||
            (employee.familyCareCount ?? 0) > 0
          }
          invalid={isInvalid("childCareCount") || isInvalid("familyCareCount")}
        >
          <label>
            子の看護等休暇の対象の子の人数（小学校3年生の修了まで）
            <input
              type="number"
              min={0}
              step={1}
              value={employee.childCareCount ?? 0}
              onChange={(event) =>
                update({ childCareCount: countOf(event.target.value) })
              }
              {...fieldProps("childCareCount", { hint: "family-leave-hint" })}
            />
          </label>
          <label>
            介護休暇の対象の家族の人数（要介護状態の家族）
            <input
              type="number"
              min={0}
              step={1}
              value={employee.familyCareCount ?? 0}
              onChange={(event) =>
                update({ familyCareCount: countOf(event.target.value) })
              }
              {...fieldProps("familyCareCount", { hint: "family-leave-hint" })}
            />
          </label>
          <p id="family-leave-hint" className="hint">
            1人なら年5日、2人以上なら年10日を、4月から翌年3月の年度ごとに取れます（育児・介護休業法第16条の2、第16条の5）。子の年齢や家族の名前は入れず、人数だけを入れます。
          </p>
        </Disclosure>
        <Disclosure
          summary="休業や休職の期間（育児休業、介護休業、休職などの人）"
          filled={(employee.absencePeriods ?? []).length > 0}
          invalid={isInvalid("absencePeriods")}
        >
          <AbsencePeriodsFields
            periods={employee.absencePeriods ?? []}
            onChange={(periods) =>
              update({
                absencePeriods: periods.length === 0 ? undefined : periods,
              })
            }
            fieldProps={fieldProps("absencePeriods", { hint: "absence-hint" })}
          />
        </Disclosure>
        <div className="buttons">
          <button type="submit">保存する</button>
          <CancelButton
            dirty={JSON.stringify(employee) !== JSON.stringify(initial)}
            onCancel={onCancel}
          />
        </div>
      </fieldset>
    </form>
  );
}

type ChangesProps = Readonly<{
  changes: readonly WorkStyleChange[];
  styles: readonly { id: string; label: string }[];
  onChange: (changes: readonly WorkStyleChange[]) => void;
  /** その適用日の変更に誤りがあるか */
  isInvalid: (from: string) => boolean;
}>;

/** 勤務形態の変更を適用日つきで足す。要件 B-09。適用日は締めの期間の初日 */
function WorkStyleChanges({
  changes,
  styles,
  onChange,
  isInvalid,
}: ChangesProps) {
  const [from, setFrom] = useState("");
  const [workStyleId, setWorkStyleId] = useState(styles[0]?.id ?? "");
  const labelOf = (id: string) =>
    styles.find((style) => style.id === id)?.label ?? id;

  return (
    <fieldset>
      <legend>勤務形態の変更</legend>
      <ul aria-label="勤務形態の変更">
        {changes.map((change) => (
          // 足した変更は欄でなく行で出す。誤りの時は行を太い枠で囲み、外すボタンに誤りの文を結び付ける（AC-K11）
          <li
            key={change.from}
            className={isInvalid(change.from) ? "invalid-entry" : undefined}
          >
            {change.from}から{labelOf(change.workStyleId)}{" "}
            <button
              type="button"
              aria-describedby={
                isInvalid(change.from) ? errorMessageId : undefined
              }
              onClick={() =>
                onChange(changes.filter((c) => c.from !== change.from))
              }
            >
              {change.from}からの変更を外す
            </button>
          </li>
        ))}
      </ul>
      <label>
        適用日（締めの期間の初日）
        <input
          type="date"
          max={dateInputMax}
          value={from}
          onChange={(event) => setFrom(event.target.value)}
        />
      </label>
      <label>
        変更後の勤務形態
        <select
          value={workStyleId}
          onChange={(event) => setWorkStyleId(event.target.value)}
        >
          {styles.map((style) => (
            <option key={style.id} value={style.id}>
              {style.label}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        disabled={from === ""}
        onClick={() => {
          onChange([...changes, { from, workStyleId }]);
          setFrom("");
        }}
      >
        勤務形態の変更を足す
      </button>
    </fieldset>
  );
}

type HolidayWeekdaysProps = Readonly<{
  own: HolidayWeekdays | undefined;
  companyWeekdays: HolidayWeekdays;
  onChange: (own: HolidayWeekdays | undefined) => void;
  fieldProps: ReturnType<ReturnType<typeof useFieldErrors>["fieldProps"]>;
}>;

const weekdayOptions = weekdayNames.map((name, day) => ({
  day: day as Weekday,
  label: `${name}曜`,
}));

/** 人ごとの休日の曜日（要件 F-11、AC-H19、AC-C29） */
function HolidayWeekdaysFields({
  own,
  companyWeekdays,
  onChange,
  fieldProps,
}: HolidayWeekdaysProps) {
  const toggle = (day: Weekday, on: boolean) =>
    own &&
    onChange({
      ...own,
      scheduledHolidayWeekdays: on
        ? [...own.scheduledHolidayWeekdays, day]
        : own.scheduledHolidayWeekdays.filter((current) => current !== day),
    });
  return (
    <fieldset>
      <legend>休日の曜日</legend>
      <label>
        <input
          type="checkbox"
          checked={own !== undefined}
          onChange={(event) =>
            onChange(
              event.target.checked
                ? {
                    legalHolidayWeekday: companyWeekdays.legalHolidayWeekday,
                    scheduledHolidayWeekdays:
                      companyWeekdays.scheduledHolidayWeekdays,
                  }
                : undefined,
            )
          }
          aria-describedby="holiday-weekdays-hint"
        />
        会社と違う曜日に休む
      </label>
      {own !== undefined && (
        <>
          <label>
            この人の法定休日の曜日
            <select
              value={own.legalHolidayWeekday}
              onChange={(event) =>
                onChange({
                  ...own,
                  legalHolidayWeekday: Number(event.target.value) as Weekday,
                })
              }
              {...fieldProps}
            >
              {weekdayOptions.map(({ day, label }) => (
                <option key={day} value={day}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <fieldset className="weekday-choices">
            <legend>この人の所定休日の曜日</legend>
            {/* 法定休日の曜日も出す。保存前の入力なので、法定休日に変えた曜日が所定休日に残っていても、ここで外せる。重なりは保存で断る（AC-H19） */}
            {weekdayOptions.map(({ day, label }) => (
              <label key={day}>
                <input
                  type="checkbox"
                  checked={own.scheduledHolidayWeekdays.includes(day)}
                  onChange={(event) => toggle(day, event.target.checked)}
                />
                {label}
              </label>
            ))}
          </fieldset>
        </>
      )}
      <p id="holiday-weekdays-hint" className="hint">
        工場は土日、営業所は水日のように、拠点や職種で休みの曜日が違う人に使います。法定休日の労働と所定の日数を、この人の曜日で数えます。祝日と会社の休日は会社の暦のまま休みです。締めた月がある人は変えられません。
      </p>
    </fieldset>
  );
}

type SecondJobProps = Readonly<{
  job: SecondJob | undefined;
  onChange: (job: SecondJob | undefined) => void;
  fieldProps: ReturnType<ReturnType<typeof useFieldErrors>["fieldProps"]>;
}>;

/** 副業・兼業の管理モデルの設定（要件 C-09、AC-H16、AC-H17、L-56） */
function SecondJobFields({ job, onChange, fieldProps }: SecondJobProps) {
  // 空の欄は NaN のまま持ち、保存の時に誤りとして知らせる。打ち直しの途中で0を入れない
  const hours = (value: number) => (Number.isNaN(value) ? "" : value);
  return (
    <fieldset>
      <legend>副業・兼業（管理モデル）</legend>
      <label>
        ほかの会社での勤務
        <select
          value={job?.order ?? none}
          onChange={(event) =>
            onChange(
              event.target.value === none
                ? undefined
                : {
                    order: event.target.value as SecondJobOrder,
                    ownLimitHours: job?.ownLimitHours ?? Number.NaN,
                    otherLimitHours: job?.otherLimitHours ?? Number.NaN,
                    from: job?.from ?? "",
                    until: job?.until,
                  },
            )
          }
          aria-describedby="second-job-hint"
        >
          <option value={none}>なし</option>
          <option value={SecondJobOrder.first}>
            自社が先に契約（自社の法定外に割増を払う）
          </option>
          <option value={SecondJobOrder.later}>
            自社が後に契約（自社の時間はすべて法定外）
          </option>
        </select>
      </label>
      {job !== undefined && (
        <>
          <label>
            自社の上限（月の時間）
            <input
              type="number"
              min="0"
              value={hours(job.ownLimitHours)}
              onChange={(event) =>
                onChange({ ...job, ownLimitHours: event.target.valueAsNumber })
              }
              {...fieldProps}
            />
          </label>
          <label>
            相手の会社の上限（月の時間）
            <input
              type="number"
              min="0"
              value={hours(job.otherLimitHours)}
              onChange={(event) =>
                onChange({
                  ...job,
                  otherLimitHours: event.target.valueAsNumber,
                })
              }
              {...fieldProps}
            />
          </label>
          <label>
            副業の開始日（必須）
            <input
              type="date"
              max={dateInputMax}
              aria-required="true"
              value={job.from}
              onChange={(event) =>
                onChange({ ...job, from: event.target.value })
              }
              {...fieldProps}
            />
          </label>
          <label>
            副業の終了日（無ければ空）
            <input
              type="date"
              max={dateInputMax}
              value={job.until ?? ""}
              onChange={(event) =>
                onChange({
                  ...job,
                  until:
                    event.target.value === none
                      ? undefined
                      : event.target.value,
                })
              }
              {...fieldProps}
            />
          </label>
        </>
      )}
      <p className="hint" id="second-job-hint">
        二つの上限の合計は80時間以内にし、自社の上限は自社の36協定の範囲にします。自社が先の時は法定外と休日労働の合計、後の時は働いた時間のすべてが、自社の上限を超えると知らせます。締めの期間が開始日から終了日と1日でも重なる月は、月の全体に当てはめます。締めた月の計算が変わる変更はできません。
      </p>
    </fieldset>
  );
}

type AbsenceProps = Readonly<{
  periods: readonly AbsencePeriod[];
  onChange: (periods: readonly AbsencePeriod[]) => void;
  fieldProps: ReturnType<ReturnType<typeof useFieldErrors>["fieldProps"]>;
}>;

/** 育児休業、介護休業、休職などの期間（要件 E-09、AC-E24、AC-E25） */
function AbsencePeriodsFields({ periods, onChange, fieldProps }: AbsenceProps) {
  const change = (index: number, period: AbsencePeriod) =>
    onChange(periods.map((p, i) => (i === index ? period : p)));
  return (
    <fieldset>
      <legend>休業と休職の期間</legend>
      {periods.map((period, index) => (
        <div key={index} className="buttons">
          <label>
            {`${index + 1}件目の種類`}
            <select
              value={period.kind}
              onChange={(event) =>
                change(index, {
                  ...period,
                  kind: event.target.value as AbsenceKind,
                })
              }
              {...fieldProps}
            >
              {Object.values(AbsenceKind).map((kind) => (
                <option key={kind} value={kind}>
                  {absenceKindLabels[kind]}
                </option>
              ))}
            </select>
          </label>
          <label>
            {`${index + 1}件目の始まりの日（必須）`}
            <input
              type="date"
              max={dateInputMax}
              aria-required="true"
              value={period.from}
              onChange={(event) =>
                change(index, { ...period, from: event.target.value })
              }
              {...fieldProps}
            />
          </label>
          <label>
            {`${index + 1}件目の終わりの日（決まっていなければ空）`}
            <input
              type="date"
              max={dateInputMax}
              value={period.until ?? ""}
              onChange={(event) =>
                change(index, {
                  ...period,
                  until:
                    event.target.value === "" ? undefined : event.target.value,
                })
              }
              {...fieldProps}
            />
          </label>
          <button
            type="button"
            className="secondary"
            onClick={() => onChange(periods.filter((_, i) => i !== index))}
          >
            {`${index + 1}件目を外す`}
          </button>
        </div>
      ))}
      <button
        type="button"
        className="secondary"
        onClick={() =>
          onChange([...periods, { kind: AbsenceKind.childcare, from: "" }])
        }
      >
        休業や休職の期間を足す
      </button>
      <p className="hint" id="absence-hint">
        期間の出勤日は、勤務表と状況の一覧で記録なしにせず、勤務表の状態の欄に種類を出します。期間の日は本人が打刻できないので、早く終えて働く時は終わりの日を直します。育児休業と介護休業の期間は、年次有給休暇の出勤率で出勤したものとして数えます（労働基準法第39条第10項）。出勤率は休暇のタブで人事・労務が入れます。
      </p>
    </fieldset>
  );
}

type OtherEmployerHoursProps = Readonly<{
  list: readonly OtherEmployerHours[];
  onChange: (list: readonly OtherEmployerHours[]) => void;
  fieldProps: ReturnType<ReturnType<typeof useFieldErrors>["fieldProps"]>;
}>;

/** 副業や兼業の相手の会社で、通算して時間外と休日労働になった時間の申告（要件 C-11、AC-C37、L-56） */
function OtherEmployerHoursFields({
  list,
  onChange,
  fieldProps,
}: OtherEmployerHoursProps) {
  const change = (index: number, hours: OtherEmployerHours) =>
    onChange(list.map((h, i) => (i === index ? hours : h)));
  return (
    <fieldset>
      <legend>ほかの会社の時間の申告（副業・兼業）</legend>
      {list.map((hours, index) => (
        <div key={index} className="buttons">
          <label>
            {`申告の${index + 1}件目の月（必須）`}
            <input
              type="month"
              aria-required="true"
              value={hours.month}
              onChange={(event) =>
                change(index, { ...hours, month: event.target.value })
              }
              {...fieldProps}
            />
          </label>
          <label>
            {`申告の${index + 1}件目の時間外と休日労働（時間）`}
            <input
              type="number"
              min="0"
              step="0.25"
              value={hours.minutes / 60}
              onChange={(event) =>
                change(index, {
                  ...hours,
                  minutes: Math.round(Number(event.target.value) * 60),
                })
              }
              {...fieldProps}
            />
          </label>
          <button
            type="button"
            className="secondary"
            onClick={() => onChange(list.filter((_, i) => i !== index))}
          >
            {`申告の${index + 1}件目を外す`}
          </button>
        </div>
      ))}
      <button
        type="button"
        className="secondary"
        onClick={() => onChange([...list, { month: "", minutes: 0 }])}
      >
        ほかの会社の時間の申告を足す
      </button>
      <p id="other-employer-hours-hint" className="hint">
        副業や兼業の相手の会社で、自社の時間と通算して時間外と休日労働になった時間を、本人の申告をもとに月ごとに入れます。休日労働を含む月100時間未満と、2から6か月の平均80時間以内に足して見ます（労働基準法第38条第1項）。月と年の上限は自社の時間だけで見て、割増賃金の計算は変えません。管理モデルで上限を決めた人は、入れなくてもかまいません。
      </p>
    </fieldset>
  );
}

type DisasterRecoveryProps = Readonly<{
  periods: readonly DatePeriod[];
  onChange: (periods: readonly DatePeriod[]) => void;
  fieldProps: ReturnType<ReturnType<typeof useFieldErrors>["fieldProps"]>;
}>;

type FixedTermContractProps = Readonly<{
  contract: FixedTermContract | undefined;
  onChange: (contract: FixedTermContract | undefined) => void;
  fieldProps: DisasterRecoveryProps["fieldProps"];
}>;

/** 有期の契約の、通算の始まりの日と満了日と更新の回数。要件 E-14、AC-E39、L-62 */
function FixedTermContractFields({
  contract,
  onChange,
  fieldProps,
}: FixedTermContractProps) {
  return (
    <fieldset>
      <legend>有期の契約</legend>
      <label>
        <input
          type="checkbox"
          checked={contract !== undefined}
          onChange={(event) =>
            onChange(
              event.target.checked
                ? { since: "", until: "", renewals: 0 }
                : undefined,
            )
          }
          aria-describedby="fixed-term-contract-hint"
        />
        期間を定めた契約で働く
      </label>
      {contract !== undefined && (
        <div className="buttons">
          <label>
            通算の始まりの日（必須）
            <input
              type="date"
              max={dateInputMax}
              aria-required="true"
              value={contract.since}
              onChange={(event) =>
                onChange({ ...contract, since: event.target.value })
              }
              {...fieldProps}
            />
          </label>
          <label>
            今の契約の満了日（必須）
            <input
              type="date"
              max={dateInputMax}
              aria-required="true"
              value={contract.until}
              onChange={(event) =>
                onChange({ ...contract, until: event.target.value })
              }
              {...fieldProps}
            />
          </label>
          <label>
            更新した回数
            <input
              type="number"
              min={0}
              step={1}
              value={contract.renewals}
              onChange={(event) =>
                onChange({ ...contract, renewals: Number(event.target.value) })
              }
              {...fieldProps}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={contract.noRenewalStated === true}
              onChange={(event) =>
                onChange({
                  ...contract,
                  noRenewalStated: event.target.checked || undefined,
                })
              }
            />
            更新しないことを契約の時に示した
          </label>
        </div>
      )}
      <p id="fixed-term-contract-hint" className="hint">
        パートや契約社員など、期間を定めて働く人に付けます。満了の60日前から、3回以上更新したか1年を超えて働いている人は、更新しない時の予告の期限（満了の30日前）を人事・労務に知らせます。通算5年を超える人は、無期の契約への転換を申し込めることを本人と人事・労務に知らせます。契約のない期間で通算が途切れた時（6か月以上など）は、その後の最初の契約の始まりの日を入れます。
      </p>
    </fieldset>
  );
}

/** 建設の事業の、災害の復旧と復興の業務に就いた期間（要件 F-14、AC-F34、L-53） */
function DisasterRecoveryFields({
  periods,
  onChange,
  fieldProps,
}: DisasterRecoveryProps) {
  const change = (index: number, period: DatePeriod) =>
    onChange(periods.map((p, i) => (i === index ? period : p)));
  return (
    <fieldset>
      <legend>建設の事業の、災害の復旧と復興の業務</legend>
      {periods.map((period, index) => (
        <div key={index} className="buttons">
          <label>
            {`災害の復旧と復興の業務の${index + 1}件目の始まりの日（必須）`}
            <input
              type="date"
              max={dateInputMax}
              aria-required="true"
              value={period.from}
              onChange={(event) =>
                change(index, { ...period, from: event.target.value })
              }
              {...fieldProps}
            />
          </label>
          <label>
            {`災害の復旧と復興の業務の${index + 1}件目の終わりの日（決まっていなければ空）`}
            <input
              type="date"
              max={dateInputMax}
              value={period.until ?? ""}
              onChange={(event) =>
                change(index, {
                  ...period,
                  until:
                    event.target.value === "" ? undefined : event.target.value,
                })
              }
              {...fieldProps}
            />
          </label>
          <button
            type="button"
            className="secondary"
            onClick={() => onChange(periods.filter((_, i) => i !== index))}
          >
            {`災害の復旧と復興の業務の${index + 1}件目を外す`}
          </button>
        </div>
      ))}
      <button
        type="button"
        className="secondary"
        onClick={() => onChange([...periods, { from: "" }])}
      >
        災害の復旧と復興の業務の期間を足す
      </button>
      <p id="disaster-recovery-hint" className="hint">
        建設の事業で、災害の復旧と復興の業務に就いた期間を入れます。締めの期間がこの期間と1日でも重なる月は、休日労働を含む月100時間未満を当てはめず、2から6か月の平均80時間以内は、平均に入る月にこの業務の月が無い時だけ見ます（労働基準法第139条）。月と年の上限、特別条項の年720時間と年6か月は当てはめます。期間の外の月は、今までどおり知らせます。
      </p>
    </fieldset>
  );
}

/**
 * 代理承認者が承認できる期間。上長の不在の間だけにし、過ぎたら自動で外す。空の時はいつでも承認できる
 * 要件 D-14、受け入れ基準 AC-D28。利用者：不在の間だけ代理承認者を立てたい上長と、それを管理する人事・労務
 */
function DelegatePeriodFields({
  period,
  onChange,
  fieldProps,
}: Readonly<{
  period: DatePeriod | undefined;
  onChange: (period: DatePeriod | undefined) => void;
  fieldProps: object;
}>) {
  const set = (from: string, until: string) =>
    onChange(
      from === "" && until === ""
        ? undefined
        : { from, until: until === "" ? undefined : until },
    );
  return (
    <fieldset>
      <legend>代理承認者が承認できる期間（任意）</legend>
      <p className="hint">
        上長の不在の間だけ代わりに承認させる時に入れます。期間の外では、代理承認者は承認できず、知らせも届きません。空の時は、いつでも承認できます。終わりの日を空にすると、始まりの日から後はずっと承認できます。
      </p>
      <label>
        代理の始まりの日
        <input
          type="date"
          max={dateInputMax}
          value={period?.from ?? ""}
          onChange={(event) => set(event.target.value, period?.until ?? "")}
          {...fieldProps}
        />
      </label>
      <label>
        代理の終わりの日
        <input
          type="date"
          max={dateInputMax}
          value={period?.until ?? ""}
          onChange={(event) => set(period?.from ?? "", event.target.value)}
        />
      </label>
    </fieldset>
  );
}

/**
 * 前もって入れる異動。適用日から所属と上長が新しい方になる。要件 H-06、受け入れ基準 AC-H21
 * 利用者：4月1日付などの異動を当日に手で書き換えている人事・労務（U-57）
 * E2E が名前の一部で探す「所属」「直属の上長」を含まない名前にする（RT-09）
 */
function TransferFields({
  transfer,
  others,
  onChange,
  fieldProps,
}: Readonly<{
  transfer: ScheduledTransfer | undefined;
  others: readonly Employee[];
  onChange: (transfer: ScheduledTransfer | undefined) => void;
  fieldProps: (field: string) => object;
}>) {
  const set = (next: Partial<ScheduledTransfer>) => {
    const merged = {
      effectiveDate: transfer?.effectiveDate ?? "",
      department: transfer?.department ?? "",
      managerId: transfer?.managerId,
      ...next,
    };
    onChange(
      merged.effectiveDate === "" &&
        merged.department === "" &&
        merged.managerId === undefined
        ? undefined
        : merged,
    );
  };
  return (
    <fieldset>
      <legend>前もって入れる異動（任意）</legend>
      <p className="hint">
        適用日から、部署と上長が下の内容に変わります。承認する人、36協定と状況の一覧の部下、給与向けのCSVの所属も、適用日から新しい方になります。適用日の前は今のままです。3つとも空にすると、異動を取り消します。
      </p>
      <label>
        異動の適用日
        <input
          type="date"
          max={dateInputMax}
          value={transfer?.effectiveDate ?? ""}
          onChange={(event) => set({ effectiveDate: event.target.value })}
          {...fieldProps("transfer.effectiveDate")}
        />
      </label>
      <label>
        異動先の部署
        <input
          value={transfer?.department ?? ""}
          onChange={(event) => set({ department: event.target.value })}
          {...fieldProps("transfer.department")}
        />
      </label>
      <label>
        異動の後の上長
        <select
          value={transfer?.managerId ?? ""}
          onChange={(event) =>
            set({
              managerId:
                event.target.value === "" ? undefined : event.target.value,
            })
          }
          {...fieldProps("transfer.managerId")}
        >
          <option value="">なし</option>
          {others.map((other) => (
            <option key={other.id} value={other.id}>
              {other.id} {other.name}
            </option>
          ))}
        </select>
      </label>
    </fieldset>
  );
}

/**
 * 登録した後に、パスワードを誰がどこで発行するかを添える。人事・労務も、新しく入った従業員には続けて発行できる（PURE P-10、AC-K75）
 */
function newEmployeePasswordNote(
  state: AppState,
  user: Employee,
  employeeId: string,
) {
  if (
    user.roles.includes("admin") ||
    (user.roles.includes("hr") &&
      canHrIssuePasswordFor(state.dependencies, user.id, employeeId))
  ) {
    return "続けて「パスワード」のタブで、仮のパスワードを発行できます。";
  }
  return "パスワードはシステム管理者が発行します。";
}
