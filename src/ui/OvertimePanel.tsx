import { useState, type FormEvent } from "react";
import { dateInputMax } from "./date-input";
import { toBusinessDate } from "../domain/business-date";
import { closingPeriodOf } from "../domain/closing";
import { approverIdsFor, delegatedManagerIdOf } from "../domain/approval";
import type { Employee } from "../domain/employee";
import {
  defaultWarningPercent,
  healthCheckThresholdMinutes,
  warningPercentLabel,
  warningPercentRange,
  type OvertimeAgreement,
} from "../domain/overtime-agreement";
import { currentMonthOf } from "../usecases/monthly-close";
import { canSeeHealthExcess, overtimeReportOf } from "../usecases/overtime";
import { saveOvertimeAgreement } from "../usecases/settings";
import { formatMinutes } from "./format";
import type { AppState } from "./useAppState";
import { OutOfScopeNote } from "./OutOfScope";
import { StatusMessage, useStatusMessage } from "./StatusMessage";
import { ChangeNoteFields } from "./ChangeNoteFields";
import type { ChangeNote } from "../domain/rule-change";
import { TableScroll } from "./TableScroll";
import {
  HealthInterviewInbox,
  HealthMeasureSection,
} from "./HealthInterviewPanel";
import { MonthPicker } from "./MonthPicker";
import { PersonTimesheet } from "./PersonTimesheet";
import { LongHint } from "./LongHint";

type Props = Readonly<{
  state: AppState;
  user: Employee;
  onError: (message: string | undefined) => void;
}>;

/** 36協定の画面で全員を見る役割。ほかの上長は、直属の部下と代理で承認する人 */
const overtimeWideRoles = ["hr", "executive", "admin"] as const;

/** 見られる人。人事・労務、経営者、システム管理者は全員、上長は直属の部下と、代理で承認する人。知らせの届く人とそろえる。要件 J-01、AC-F46 */
export function overtimeTargetsOf(
  user: Employee,
  employees: readonly Employee[],
  today: string,
) {
  if (overtimeWideRoles.some((r) => user.roles.includes(r as never))) {
    return employees;
  }
  // 異動の適用日からは、新しい上長の部下になる。要件 H-06
  return employees.filter(
    (e) =>
      e.id !== user.id &&
      approverIdsFor(e.id, employees, today).includes(user.id),
  );
}

/** タブを開ける人。「上長」の役割が無くても、部下のいる人と代理で承認する人は開ける。承認と状況のタブとそろえる。AC-F47 */
export const canSeeOvertime = (
  user: Employee,
  employees: readonly Employee[],
  today: string,
) =>
  user.roles.includes("manager") ||
  overtimeTargetsOf(user, employees, today).length > 0;

/** 36協定の状況。画面 S-12 */
export function OvertimePanel({ state, user, onError }: Props) {
  const { dependencies } = state;
  const [month, setMonth] = useState(() => currentMonthOf(dependencies));
  const today = toBusinessDate(dependencies.now());
  const employees = overtimeTargetsOf(
    user,
    dependencies.repositories.employees.list(),
    today,
  );
  // 36協定の1か月は、締めの期間と同じとみなす。製品企画の答え（2026-12-14）。要件 F-02、G-04、受け入れ基準 AC-F19
  const period = closingPeriodOf(
    month,
    dependencies.repositories.settings.get().closingDay,
  );
  // 見る人の役割で数える範囲が変わるので、範囲と人数を出す。不具合 D-009 の水平展開
  const wideOvertime = overtimeWideRoles.some((r) =>
    user.roles.includes(r as never),
  );
  // 代理承認者として見る人。上長が誰かを氏名の下に添え、直属の部下と分ける。AC-F46
  const people = dependencies.repositories.employees.list();
  const managerNameOf = (e: Employee) =>
    wideOvertime
      ? undefined
      : people.find(
          ({ id }) => id === delegatedManagerIdOf(e.id, user.id, people, today),
        )?.name;
  const isDelegated = (e: Employee) => managerNameOf(e) !== undefined;
  const allReports = employees.map((e) =>
    overtimeReportOf(dependencies, e, month, today),
  );
  // 上限に近い人を目で探さずに済むよう、知らせの重い順、時間の長い順に並べ、知らせのある人だけに絞れるようにする（PURE の P-12、AC-F43）
  const [order, setOrder] = useState<"risk" | "id">("risk");
  const [onlyAlerts, setOnlyAlerts] = useState(false);
  const alertsOf = (report: (typeof allReports)[number]) => [
    ...(report.status?.alerts ?? []).map((alert) =>
      alert.level === "exceeded"
        ? `上限超過：${alert.message}`
        : `予告：${alert.message}`,
    ),
    ...(canSeeHealthExcess(user) &&
    report.healthExcessMinutes > healthCheckThresholdMinutes
      ? ["月80時間を超えています。本人に超えた時間を知らせています。"]
      : []),
  ];
  const levelOf = (report: (typeof allReports)[number]) => {
    const alerts = report.status?.alerts ?? [];
    if (alerts.some((a) => a.level === "exceeded")) return 2;
    if (alerts.length > 0 || alertsOf(report).length > 0) return 1;
    return 0;
  };
  const exceededCount = allReports.filter((r) => levelOf(r) === 2).length;
  const warnedCount = allReports.filter((r) => levelOf(r) === 1).length;
  const reports = allReports
    .filter((r) => !onlyAlerts || levelOf(r) > 0)
    .sort((a, b) =>
      order === "id"
        ? a.employee.id.localeCompare(b.employee.id)
        : levelOf(b) - levelOf(a) ||
          Math.max(b.status?.monthlyMinutes ?? -1, b.forecastMinutes ?? -1) -
            Math.max(a.status?.monthlyMinutes ?? -1, a.forecastMinutes ?? -1) ||
          a.employee.id.localeCompare(b.employee.id),
    );
  const agreement = dependencies.repositories.settings.get().overtimeAgreement;
  const canEdit = user.roles.includes("hr") || user.roles.includes("admin");
  // 月80時間を超えた時間は、本人の知らせと人事・労務の一覧に出し、上長には出さない。知らせを受ける人とそろえる。AC-F07
  const canSeeHealth = canSeeHealthExcess(user);

  return (
    <section aria-labelledby="overtime-heading">
      <h2 id="overtime-heading">36協定の状況</h2>
      <MonthPicker label="月" value={month} onChange={setMonth} />
      <p>
        対象：
        {wideOvertime
          ? "全員"
          : employees.every((e) => !isDelegated(e))
            ? "直属の部下"
            : employees.every(isDelegated)
              ? "代理で承認する人"
              : "直属の部下と、代理で承認する人"}
        （{employees.length}人）。見る人の役割で範囲が変わります。
      </p>
      <p>
        36協定の「1か月」は、締めの期間と同じとみなして数えます。{month}
        分は{period.first}から{period.last}です。
      </p>
      <p role="status">
        上限超過 {exceededCount}人、予告などほかの知らせ {warnedCount}人
      </p>
      <div className="list-filters">
        <label>
          並び
          <select
            value={order}
            onChange={(event) => setOrder(event.target.value as "risk" | "id")}
          >
            <option value="risk">上限に近い順</option>
            <option value="id">番号順</option>
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            checked={onlyAlerts}
            onChange={(event) => setOnlyAlerts(event.target.checked)}
          />
          知らせのある人だけ
        </label>
      </div>
      <TableScroll label={`${month}の時間外と休日労働`}>
        <table>
          <caption>{month}の時間外と休日労働</caption>
          <thead>
            <tr>
              <th>番号</th>
              <th>氏名</th>
              <th>月の法定外</th>
              <th>月末の見込み</th>
              <th>対象期間の法定外</th>
              <th>法定外と法定休日</th>
              <th>2から6か月の平均（最大）</th>
              <th>月の上限を超えた回数</th>
              {canSeeHealth && <th>週40時間を超えた時間</th>}
              <th>知らせ</th>
            </tr>
          </thead>
          <tbody>
            {reports.map(
              ({ employee, status, forecastMinutes, healthExcessMinutes }) => (
                <tr key={employee.id}>
                  <td>{employee.id}</td>
                  <td className="nowrap">
                    <PersonTimesheet employeeId={employee.id} month={month}>
                      {employee.name}
                    </PersonTimesheet>
                    {isDelegated(employee) && (
                      <>
                        <br />
                        <span className="hint">
                          {`代理（上長は${managerNameOf(employee)}）`}
                        </span>
                      </>
                    )}
                  </td>
                  {status ? (
                    <>
                      <td>{formatMinutes(status.monthlyMinutes)}</td>
                      <td>
                        {forecastMinutes === undefined
                          ? "なし"
                          : formatMinutes(forecastMinutes)}
                      </td>
                      <td>{formatMinutes(status.yearlyMinutes)}</td>
                      <td>{formatMinutes(status.withHolidayMinutes)}</td>
                      <td>{formatMinutes(status.maxAverageMinutes)}</td>
                      <td>{status.monthsOverLimit}回</td>
                    </>
                  ) : (
                    <td colSpan={6}>管理監督者のため36協定の対象外</td>
                  )}
                  {canSeeHealth && (
                    <td>{formatMinutes(healthExcessMinutes)}</td>
                  )}
                  <td>
                    {alertsOf({
                      employee,
                      status,
                      forecastMinutes,
                      healthExcessMinutes,
                      month,
                    }).join(" ") || "なし"}
                  </td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      </TableScroll>
      <LongHint
        summary={
          <>
            月末の見込みが月の上限の{warningPercentLabel(agreement)}
            に届く人は、本人、上長、人事・労務に予告します。
          </>
        }
      >
        月末の見込みは、今日より前の出勤日の法定外を出勤日の数で割り、その月の出勤日の数を掛けた目安です。フレックスの人は総労働を同じように伸ばし、総枠を超える分を見込みにします。{" "}
      </LongHint>
      <LongHint
        summary={
          <>
            月の上限を超えた回数は、対象期間（{agreement.startMonth}
            月から）に月の上限を超えた月の数です。
          </>
        }
      >
        {agreement.specialClause
          ? `特別条項の年${agreement.specialClause.monthsPerYear}回までは協定の範囲内のため、それだけでは知らせを出しません。${agreement.specialClause.monthsPerYear}回に達した時に予告し、超えると上限超過を知らせます。`
          : "特別条項が無いため、超えた月はその月の上限超過として知らせます。"}
      </LongHint>
      <AgreementForm
        key={state.revision}
        state={state}
        user={user}
        canEdit={canEdit}
        onError={onError}
      />
      <HealthInterviewInbox state={state} user={user} onError={onError} />
      <HealthMeasureSection state={state} user={user} onError={onError} />
      <OutOfScopeNote id="L-42" />
    </section>
  );
}

const hoursToMinutes = (value: string) => Math.round(Number(value) * 60);
const minutesToHours = (minutes: number) => String(minutes / 60);

function AgreementForm({
  state,
  user,
  canEdit,
  onError,
}: Props & Readonly<{ canEdit: boolean }>) {
  const current =
    state.dependencies.repositories.settings.get().overtimeAgreement;
  const special = current.specialClause;
  const [form, setForm] = useState({
    startMonth: String(current.startMonth),
    monthly: minutesToHours(current.monthlyLimitMinutes),
    yearly: minutesToHours(current.yearlyLimitMinutes),
    hasSpecial: special !== undefined,
    specialYearly: minutesToHours(special?.yearlyLimitMinutes ?? 720 * 60),
    specialMonthly: minutesToHours(
      special?.monthlyWithHolidayCapMinutes ?? 100 * 60,
    ),
    specialMonths: String(special?.monthsPerYear ?? 6),
    driverYearly: minutesToHours(special?.driverYearlyLimitMinutes ?? 960 * 60),
    validFrom: current.validFrom ?? "",
    validTo: current.validTo ?? "",
    warningPercent: String(current.warningPercent ?? defaultWarningPercent),
  });
  const set = (key: keyof typeof form, value: string | boolean) =>
    setForm({ ...form, [key]: value });
  const [note, setNote] = useState<ChangeNote>({});
  // 登録が済んだことを、読み上げにも知らせる。AC-K31
  const [status, setStatus] = useStatusMessage();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const agreement: OvertimeAgreement = {
      startMonth: Number(form.startMonth),
      monthlyLimitMinutes: hoursToMinutes(form.monthly),
      yearlyLimitMinutes: hoursToMinutes(form.yearly),
      specialClause: form.hasSpecial
        ? {
            yearlyLimitMinutes: hoursToMinutes(form.specialYearly),
            monthlyWithHolidayCapMinutes: hoursToMinutes(form.specialMonthly),
            monthsPerYear: Number(form.specialMonths),
            driverYearlyLimitMinutes: hoursToMinutes(form.driverYearly),
          }
        : undefined,
      validFrom: form.validFrom === "" ? undefined : form.validFrom,
      validTo: form.validTo === "" ? undefined : form.validTo,
      warningPercent:
        form.warningPercent === "" ? Number.NaN : Number(form.warningPercent),
    };
    const message = state.run(() =>
      saveOvertimeAgreement(state.dependencies, user, agreement, note),
    );
    onError(message);
    if (message === undefined) setNote({});
    setStatus(message === undefined ? "36協定を登録しました。" : undefined);
  };

  const agreementForm = (
    <form onSubmit={submit}>
      <fieldset disabled={!canEdit}>
        <legend>36協定の内容</legend>
        <label>
          起算月
          <input
            type="number"
            min={1}
            max={12}
            value={form.startMonth}
            onChange={(e) => set("startMonth", e.target.value)}
          />
        </label>
        <label>
          有効期間の始まり
          <input
            type="date"
            max={dateInputMax}
            value={form.validFrom}
            onChange={(e) => set("validFrom", e.target.value)}
          />
        </label>
        <label>
          有効期間の終わり
          <input
            type="date"
            max={dateInputMax}
            value={form.validTo}
            onChange={(e) => set("validTo", e.target.value)}
          />
        </label>
        {form.validTo === "" && (
          <p className="hint" role="note" aria-label="有効期間の知らせ">
            有効期間の終わりが空です。協定に定めた有効期間を入れると、切れる30日前から知らせます（労働基準法施行規則第17条第1項第1号）。労働協約による協定で期間の定めが無い時は、労働協約の有効期間を入れます。
          </p>
        )}
        <label>
          予告する割合（上限の%）
          <input
            type="number"
            min={warningPercentRange.min}
            max={warningPercentRange.max}
            step={5}
            value={form.warningPercent}
            onChange={(e) => set("warningPercent", e.target.value)}
            aria-describedby="warning-percent-hint"
          />
        </label>
        <p id="warning-percent-hint" className="hint">
          時間外がこの割合に達した時と、月末の見込みが届く時に予告します。50から95%で、初めは80%（8割）です。早めに知りたい会社は小さく、知らせを減らしたい会社は大きくします。
        </p>
        <label>
          月の上限（時間）
          <input
            type="number"
            value={form.monthly}
            onChange={(e) => set("monthly", e.target.value)}
          />
        </label>
        <label>
          年の上限（時間）
          <input
            type="number"
            value={form.yearly}
            onChange={(e) => set("yearly", e.target.value)}
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={form.hasSpecial}
            onChange={(e) => set("hasSpecial", e.target.checked)}
          />
          特別条項あり
        </label>
        {form.hasSpecial && (
          <>
            <label>
              特別条項の年の上限（時間）
              <input
                type="number"
                value={form.specialYearly}
                onChange={(e) => set("specialYearly", e.target.value)}
              />
            </label>
            <label>
              休日労働を含む月の上限。この時間に達すると超過（時間）
              <input
                type="number"
                value={form.specialMonthly}
                onChange={(e) => set("specialMonthly", e.target.value)}
              />
            </label>
            <label>
              月の上限を超えられる回数（年）
              <input
                type="number"
                value={form.specialMonths}
                onChange={(e) => set("specialMonths", e.target.value)}
              />
            </label>
            <label>
              運転の業務の人の、特別条項の年の上限（時間）
              <input
                type="number"
                max={960}
                value={form.driverYearly}
                onChange={(e) => set("driverYearly", e.target.value)}
                aria-describedby="driver-yearly-hint"
              />
            </label>
            <p id="driver-yearly-hint" className="hint">
              従業員のタブで運転の業務の印を付けた人に使います。法令の上限は960時間で、協定でそれより短く決めた時に入れます。
            </p>
          </>
        )}
        {canEdit && (
          <ChangeNoteFields subject="36協定" note={note} onChange={setNote} />
        )}
        {canEdit && <button type="submit">36協定を登録する</button>}
      </fieldset>
    </form>
  );
  // 協定の内容は年に1回ほどしか変えないため、たたんで出す。表と知らせを先に読めるようにする（AC-F44、AC-F45）
  // 変えられる人には、有効期間の終わりが空の時だけ、警告が見えるよう開いて出す
  return (
    <>
      <details
        className="agreement-view"
        open={canEdit && current.validTo === undefined}
      >
        <summary>
          {canEdit ? "36協定の内容を見る、変える" : "36協定の内容を見る"}
        </summary>
        {agreementForm}
      </details>
      <StatusMessage shown={status} />
    </>
  );
}
