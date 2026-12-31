import { leaveTextOn } from "../usecases/leave-text";
import { useState, type FormEvent } from "react";
import type { Employee } from "../domain/employee";
import {
  annualLeaveAmountText,
  attendancePercentOf,
  lastDayBefore,
  leaveLedgerOf,
  type LeaveLedgerRow,
  type AnnualLeaveGrant,
} from "../domain/leave";
import { toBusinessDate } from "../domain/business-date";
import { leaveSummaryOf } from "../usecases/leave";
import {
  familyLeaveDayHoursOn,
  familyLeaveSummaryOf,
} from "../usecases/family-leave";
import {
  familyLeaveAmountText,
  type FamilyLeaveStatus,
} from "../domain/family-leave";
import {
  grantDatesOf,
  recordAttendanceRate,
} from "../usecases/attendance-rate";
import type { AppState } from "./useAppState";
import { AnnualLeaveOverview } from "./AnnualLeaveOverview";
import { AnnualLeaveRemaining } from "./AnnualLeaveRemaining";
import { TableScroll } from "./TableScroll";
import { LeaveDesignationForm } from "./LeaveDesignationForm";
import { LeaveOnHolidayList } from "./LeaveOnHolidayList";
import { LeavePlanForm } from "./LeavePlanForm";
import { LongHint } from "./LongHint";
import type { RequestPrefill } from "./RequestPanel";

type Props = Readonly<{
  state: AppState;
  user: Employee;
  onError: (message: string | undefined) => void;
}>;

type PanelProps = Props &
  Readonly<{
    /** 残りを見たその場から、休暇の申請の欄へ進む。AC-K92 */
    onRequest: (prefill: RequestPrefill) => void;
  }>;

/** 付与日数の表示。比例付与と、出勤率が8割未満で付与しなかったことを添える。AC-E10 */
const grantDaysLabel = (grant: AnnualLeaveGrant) =>
  `${grant.days}日${grant.proportional ? "（比例付与）" : ""}${
    grant.belowAttendance
      ? `（出勤率${attendancePercentOf(grant.belowAttendance)}%が8割未満のため付与なし）`
      : ""
  }`;

export function LeavePanel({ state, user, onError, onRequest }: PanelProps) {
  const { dependencies } = state;
  const summary = leaveSummaryOf(dependencies, user);
  const isHr = user.roles.includes("hr");
  const [designee, setDesignee] = useState<{ employeeId: string }>();
  const today = toBusinessDate(dependencies.now());
  // 時間単位の年休で端が出た時に「9日と6時間」と読むための、今日の1日分の時間数。AC-E41
  const dayHours = familyLeaveDayHoursOn(dependencies, user, today);
  const text = (days: number) => annualLeaveAmountText(days, dayHours);
  const { leaveTypes } = dependencies.repositories.settings.get();
  const nameOf = (typeId: string) =>
    leaveTypes.find(({ id }) => id === typeId)?.name ?? typeId;

  // 取った休暇は何年分も残るので、今の付与の日からの分だけを先に出し、前の分はたたむ。AC-K92
  const latestGrant = summary.grants.findLast(
    ({ grantDate }) => grantDate <= today,
  )?.grantDate;
  // 休暇は申請した順に残るので、日付の順に並べてから分ける
  const byDate = summary.taken.toSorted((a, b) => a.date.localeCompare(b.date));
  const isEarlier = ({ date }: { date: string }) =>
    latestGrant !== undefined && date < latestGrant;
  const earlier = byDate.filter(isEarlier);
  const recent = byDate.filter((leave) => !isEarlier(leave));
  const takenRow = (leave: (typeof summary.taken)[number]) => (
    <li key={`${leave.date}-${leave.typeId}-${leave.unit}`}>
      {leave.date} {nameOf(leave.typeId)}（
      {leaveTextOn(dependencies, user.id, leave.date, leave)}）
      {leave.designated ? "（使用者の時季指定）" : ""}
      {leave.planned ? "（計画的付与）" : ""}
      {leave.date > today ? "（予定）" : ""}
    </li>
  );

  return (
    <section aria-labelledby="leave-heading">
      <h2 id="leave-heading">休暇</h2>
      {/* 人事・労務が毎週見るのは全員の分なので、自分の分より先に出す（AC-E47） */}
      {isHr && (
        <>
          <AnnualLeaveOverview
            state={state}
            onDesignate={(employeeId) => setDesignee({ employeeId })}
          />
          <LeaveOnHolidayList dependencies={dependencies} />
          <h3>自分の休暇</h3>
        </>
      )}
      <AnnualLeaveRemaining summary={summary} dayHours={dayHours} />
      <div className="leave-request">
        <button
          type="button"
          className="primary"
          onClick={() => onRequest({ date: today, kind: "leave" })}
        >
          休暇を申請する
        </button>
      </div>
      <TableScroll label="年次有給休暇の付与">
        <table>
          <caption>年次有給休暇の付与</caption>
          <thead>
            <tr>
              <th>付与の日</th>
              <th>日数</th>
              <th>今日の時点の残り</th>
              <th>承認済みの予定を引いた残り</th>
              <th>使える最後の日</th>
            </tr>
          </thead>
          <tbody>
            {summary.balance.grants.map((grant) => (
              <tr key={grant.grantDate}>
                <td>{grant.grantDate}</td>
                <td>{grantDaysLabel(grant)}</td>
                <td>{text(grant.remaining)}</td>
                <td>
                  {text(
                    summary.planned.grants.find(
                      (g) => g.grantDate === grant.grantDate,
                    )?.remaining ?? grant.remaining,
                  )}
                </td>
                <td>{lastDayBefore(grant.expiresOn)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>
      <h3>年5日の取得</h3>
      <ul aria-label="年5日の取得">
        {summary.fiveDays.map((status) => (
          <li key={status.grantDate}>
            {status.grantDate}の付与：{lastDayBefore(status.deadline)}までに
            {status.takenDays}日取得
            {status.plannedDays > 0 && `、${status.plannedDays}日予定`}
            {status.takenDays >= 5
              ? "（済み）"
              : status.takenDays + status.plannedDays >= 5
                ? "（予定どおり取れば5日）"
                : "（5日に足りない）"}
          </li>
        ))}
      </ul>
      <FamilyLeaveSummary
        statuses={familyLeaveSummaryOf(dependencies, user)}
        nameOf={nameOf}
      />
      {summary.taken.length > 0 && <h3>取得した休暇</h3>}
      {recent.length > 0 && (
        <ul aria-label="取得した休暇">{recent.map(takenRow)}</ul>
      )}
      {earlier.length > 0 && (
        <details className="history">
          <summary>
            {latestGrant}より前の分（{earlier.length}件）
          </summary>
          <ul aria-label="前に取得した休暇">{earlier.map(takenRow)}</ul>
        </details>
      )}
      {isHr && (
        <>
          <LeaveLedger state={state} />
          <AttendanceRateForm state={state} user={user} onError={onError} />
          <LeaveDesignationForm
            state={state}
            user={user}
            onError={onError}
            target={designee}
          />
          <LeavePlanForm state={state} user={user} onError={onError} />
        </>
      )}
    </section>
  );
}

/** 子の看護等休暇と介護休暇の、今の年度の日数と残り。対象が0人の種類は出さない。AC-E36、要件 E-10 */
function FamilyLeaveSummary({
  statuses,
  nameOf,
}: Readonly<{
  statuses: readonly FamilyLeaveStatus[];
  nameOf: (typeId: string) => string;
}>) {
  if (statuses.length === 0) return null;
  return (
    <>
      <h3>子の看護等休暇と介護休暇</h3>
      <ul aria-label="子の看護等休暇と介護休暇">
        {statuses.map((status) => (
          <li key={status.typeId}>
            {nameOf(status.typeId)}：{status.first}から{status.last}の年度に
            {status.days}日（対象{status.count}人、時間単位の1日は
            {status.dayHours}時間）。残り
            {familyLeaveAmountText(status.remainingHours, status.dayHours)}
            （承認済みの予定を含む）
          </li>
        ))}
      </ul>
    </>
  );
}

/**
 * 管理簿の日数の欄の文。時間単位の年休で端が出ると「19日と7時間」のように出す（AC-E41、D-058 のレビュー）
 * 時効で消えた日数は、期限がまだ来ていなければ空にする
 */
export function ledgerAmountTexts(row: LeaveLedgerRow, dayHours?: number) {
  const text = (days: number) => annualLeaveAmountText(days, dayHours);
  return {
    takenDays: text(row.takenDays),
    usedDays: text(row.usedDays),
    expiredDays: row.expiredDays === undefined ? "" : text(row.expiredDays),
    remainingDays: text(row.remainingDays),
  };
}

/**
 * 年次有給休暇の管理簿。基準日、付与日数、時季（取得日）、取得日数を出す。AC-E05、要件 E-04
 * 労働基準法施行規則第24条の7。期間の満了後3年までの付与を載せる。AC-E27
 */
function LeaveLedger({ state }: Readonly<{ state: AppState }>) {
  const { dependencies } = state;
  const employees = dependencies.repositories.employees.list();
  const today = toBusinessDate(dependencies.now());
  // 毎月見るのは今の基準日の分なので、それだけを先に出す。前の分は、残す期間のものをすべて見られる（AC-E45）
  const [query, setQuery] = useState("");
  const [showsPast, setShowsPast] = useState(false);
  const word = query.trim();
  const allRows = employees.flatMap((employee) => {
    const summary = leaveSummaryOf(dependencies, employee, today);
    const dayHours = familyLeaveDayHoursOn(dependencies, employee, today);
    const ledger = leaveLedgerOf(summary.grants, summary.taken, today);
    // 管理簿は今日までの付与だけを載せるので、いちばん新しいものが今の基準日
    const currentDate = ledger
      .map((row) => row.grant.grantDate)
      .sort()
      .at(-1);
    // 今の基準日の1行だけを出す時も、前の分の使える残りを見落とさないよう、残りの欄に添える
    const pastRemaining = ledger
      .filter((row) => row.grant.grantDate !== currentDate)
      .reduce((sum, row) => sum + row.remainingDays, 0);
    return ledger.map((row) => ({
      employee,
      pastRemaining:
        pastRemaining > 0
          ? annualLeaveAmountText(pastRemaining, dayHours)
          : undefined,
      isPast: row.grant.grantDate !== currentDate,
      ...row,
      amounts: ledgerAmountTexts(row, dayHours),
      takenDates: row.taken.map(
        (t) =>
          `${t.date}${t.unit === "full" ? "" : `（${leaveTextOn(dependencies, employee.id, t.date, t)}）`}${
            t.designated ? "（時季指定）" : ""
          }${t.planned ? "（計画的付与）" : ""}`,
      ),
    }));
  });
  const matched = allRows.filter(
    ({ employee }) =>
      employee.id.includes(word) || employee.name.includes(word),
  );
  const pastCount = matched.filter(({ isPast }) => isPast).length;
  const rows = matched.filter(({ isPast }) => showsPast || !isPast);
  const people = new Set(matched.map(({ employee }) => employee.id)).size;

  return (
    <>
      <div className="list-filters">
        <label>
          管理簿の検索（番号か氏名）
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={showsPast}
            onChange={(event) => setShowsPast(event.target.checked)}
          />
          {`前の基準日も出す（${pastCount}件）`}
        </label>
      </div>
      <p className="hint" aria-live="polite">
        {`${people}人`}
      </p>
      <TableScroll label="年次有給休暇の管理簿">
        <table>
          <caption>年次有給休暇の管理簿</caption>
          <thead>
            <tr>
              <th>番号</th>
              <th>氏名</th>
              <th>基準日</th>
              {/* いちばん先に見る残りは、狭い画面で隠れる右の端でなく、基準日の次に置く。付与日数は「付与なし」の理由で長くなるので、その前にする（AC-E46） */}
              <th>残り</th>
              <th>付与日数</th>
              <th>取得日</th>
              <th>取得日数</th>
              <th>この付与から使った日数</th>
              <th>時効で消えた日数</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(
              ({ employee, grant, takenDates, amounts, pastRemaining }) => (
                <tr key={`${employee.id}-${grant.grantDate}`}>
                  <td>{employee.id}</td>
                  <td>{employee.name}</td>
                  <td>{grant.grantDate}</td>
                  <td>
                    {amounts.remainingDays}
                    {!showsPast &&
                      pastRemaining !== undefined &&
                      `（ほかに前の分${pastRemaining}）`}
                  </td>
                  <td>{grantDaysLabel(grant)}</td>
                  <td>{takenDates.join("、")}</td>
                  <td>{amounts.takenDays}</td>
                  <td>{amounts.usedDays}</td>
                  <td>{amounts.expiredDays}</td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      </TableScroll>
      <LongHint summary={"取得日数は基準日から1年に取った日数です。"}>
        年次有給休暇は古い付与から先に使うので、取った日が次の基準日の後でも、前の付与から引くことがあります。付与日数は、この付与から使った日数と、時効で消えた日数と、残りを足した数です。
      </LongHint>
    </>
  );
}

/**
 * 基準日の出勤率を入れる。人事・労務だけに出す。8割未満なら、その基準日には付与しない
 * 要件 E-11、受け入れ基準 AC-E10、AC-E11。労働基準法第39条第1項、第10項
 */
function AttendanceRateForm({ state, user, onError }: Props) {
  const { dependencies } = state;
  const employees = dependencies.repositories.employees.list();
  const [employeeId, setEmployeeId] = useState(employees[0]?.id ?? "");
  const employee = employees.find(({ id }) => id === employeeId);
  const grantDates = employee ? grantDatesOf(dependencies, employee) : [];
  const [grantDate, setGrantDate] = useState("");
  const [workDays, setWorkDays] = useState("");
  const [attendedDays, setAttendedDays] = useState("");
  const [status, setStatus] = useState<string | undefined>(undefined);
  const selectedDate = grantDates.includes(grantDate)
    ? grantDate
    : (grantDates.at(-1) ?? "");

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const error = state.run(() =>
      recordAttendanceRate(dependencies, user, employeeId, {
        grantDate: selectedDate,
        workDays: Number(workDays),
        attendedDays: Number(attendedDays),
      }),
    );
    onError(error);
    setStatus(
      error === undefined
        ? `${employeeId}の${selectedDate}の出勤率を登録しました。`
        : undefined,
    );
  };

  return (
    <form onSubmit={submit}>
      <fieldset>
        <legend>基準日の出勤率</legend>
        <LongHint
          summary={
            "基準日の前の1年（最初は入社から6か月）の全労働日と出勤した日を入れます。8割未満なら付与せず、入れていない基準日は8割を満たすものとして付与します。"
          }
        >
          業務上の傷病の休業、育児休業、介護休業、産前産後の休業、年次有給休暇の日、遅刻や早退をした日、会社が正当な理由なく働かせなかった日は出勤に数えます。所定休日に働いた日、会社の都合で休ませた日、代替休暇を取った日は全労働日に入れません。私傷病の欠勤は出勤に数えません（労働基準法第39条第1項、第10項）。
        </LongHint>
        <label>
          従業員
          <select
            value={employeeId}
            onChange={(e) => setEmployeeId(e.target.value)}
          >
            {employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.id} {e.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          基準日
          <select
            value={selectedDate}
            onChange={(e) => setGrantDate(e.target.value)}
          >
            {grantDates.map((date) => (
              <option key={date} value={date}>
                {date}
              </option>
            ))}
          </select>
        </label>
        <label>
          全労働日（日）
          <input
            type="number"
            min={1}
            value={workDays}
            onChange={(e) => setWorkDays(e.target.value)}
          />
        </label>
        <label>
          出勤した日（日）
          <input
            type="number"
            min={0}
            value={attendedDays}
            onChange={(e) => setAttendedDays(e.target.value)}
          />
        </label>
        <button type="submit">出勤率を登録する</button>
      </fieldset>
      {status && <p role="status">{status}</p>}
    </form>
  );
}
