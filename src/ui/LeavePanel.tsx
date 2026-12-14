import type { Employee } from "../domain/employee";
import { lastDayBefore, leaveLedgerOf, leaveUnitLabels } from "../domain/leave";
import { toBusinessDate } from "../domain/business-date";
import { leaveSummaryOf } from "../usecases/leave";
import type { AppState } from "./useAppState";
import { OutOfScopeNote } from "./OutOfScope";
import { AnnualLeaveRemaining } from "./AnnualLeaveRemaining";
import { LeaveDesignationForm } from "./LeaveDesignationForm";

type Props = Readonly<{
  state: AppState;
  user: Employee;
  onError: (message: string | undefined) => void;
}>;

export function LeavePanel({ state, user, onError }: Props) {
  const { dependencies } = state;
  const summary = leaveSummaryOf(dependencies, user);
  const { leaveTypes } = dependencies.repositories.settings.get();
  const nameOf = (typeId: string) =>
    leaveTypes.find(({ id }) => id === typeId)?.name ?? typeId;

  return (
    <section aria-labelledby="leave-heading">
      <h2 id="leave-heading">休暇</h2>
      <AnnualLeaveRemaining summary={summary} />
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
              <td>
                {grant.days}日{grant.proportional ? "（比例付与）" : ""}
              </td>
              <td>{grant.remaining}日</td>
              <td>
                {summary.planned.grants.find(
                  (g) => g.grantDate === grant.grantDate,
                )?.remaining ?? grant.remaining}
                日
              </td>
              <td>{lastDayBefore(grant.expiresOn)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3>年5日の取得</h3>
      <ul aria-label="年5日の取得">
        {summary.fiveDays.map((status) => (
          <li key={status.grantDate}>
            {status.grantDate}の付与：{lastDayBefore(status.deadline)}までに
            {status.takenDays}日取得
            {status.takenDays >= 5 ? "（済み）" : "（5日に足りない）"}
          </li>
        ))}
      </ul>
      <h3>取得した休暇</h3>
      <ul aria-label="取得した休暇">
        {summary.taken.map((leave) => (
          <li key={`${leave.date}-${leave.unit}`}>
            {leave.date} {nameOf(leave.typeId)}（{leaveUnitLabels[leave.unit]}）
            {leave.designated ? "（使用者の時季指定）" : ""}
          </li>
        ))}
      </ul>
      {user.roles.includes("hr") && (
        <>
          <LeaveLedger state={state} />
          <LeaveDesignationForm state={state} user={user} onError={onError} />
        </>
      )}
      <OutOfScopeNote id="L-14" />
    </section>
  );
}

/**
 * 年次有給休暇の管理簿。基準日、付与日数、時季（取得日）、取得日数を出す。AC-E05、要件 E-04
 * 労働基準法施行規則第24条の7。期間の満了後3年までの付与を載せる。AC-E27
 */
function LeaveLedger({ state }: Readonly<{ state: AppState }>) {
  const { dependencies } = state;
  const employees = dependencies.repositories.employees.list();
  const today = toBusinessDate(dependencies.now());
  const rows = employees.flatMap((employee) => {
    const summary = leaveSummaryOf(dependencies, employee, today);
    return leaveLedgerOf(summary.grants, summary.taken, today).map((row) => ({
      employee,
      ...row,
      takenDates: row.taken.map(
        (t) =>
          `${t.date}${t.unit === "full" ? "" : `（${leaveUnitLabels[t.unit]}）`}${
            t.designated ? "（時季指定）" : ""
          }`,
      ),
    }));
  });

  return (
    <table>
      <caption>年次有給休暇の管理簿</caption>
      <thead>
        <tr>
          <th>番号</th>
          <th>氏名</th>
          <th>基準日</th>
          <th>付与日数</th>
          <th>取得日</th>
          <th>取得日数</th>
          <th>時効で消えた日数</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ employee, grant, takenDates, takenDays, expiredDays }) => (
          <tr key={`${employee.id}-${grant.grantDate}`}>
            <td>{employee.id}</td>
            <td>{employee.name}</td>
            <td>{grant.grantDate}</td>
            <td>
              {grant.days}日{grant.proportional ? "（比例付与）" : ""}
            </td>
            <td>{takenDates.join("、")}</td>
            <td>{`${takenDays}日`}</td>
            <td>{expiredDays === undefined ? "" : `${expiredDays}日`}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
