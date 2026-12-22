import { useState } from "react";
import type { Employee } from "../domain/employee";
import {
  acceptHealthInterview,
  healthInterviewRequestsFor,
  requestableMonthsOf,
  requestHealthInterview,
} from "../usecases/health-interview";
import type { AppState } from "./useAppState";
import { TableScroll } from "./TableScroll";

type Props = Readonly<{
  state: AppState;
  user: Employee;
  onError: (message: string | undefined) => void;
}>;

/**
 * 本人の、医師の面接指導の申出。月80時間を超えた月がある時か、申し出たことがある時だけ出す
 * 要件 F-13、受け入れ基準 AC-F30。労働安全衛生法第66条の8
 */
export function HealthInterviewRequestSection({ state, user, onError }: Props) {
  const { dependencies } = state;
  const [status, setStatus] = useState<string | undefined>(undefined);
  const months = requestableMonthsOf(dependencies, user);
  const mine = healthInterviewRequestsFor(dependencies, user).filter(
    (r) => r.employeeId === user.id,
  );
  if (months.length === 0 && mine.length === 0) return null;

  const request = (month: string) => {
    const error = state.run(() =>
      requestHealthInterview(dependencies, user, month),
    );
    onError(error);
    setStatus(
      error === undefined
        ? `${month}分の医師の面接指導を申し出ました。人事・労務が受け付けます。`
        : undefined,
    );
  };

  return (
    <section aria-labelledby="health-interview-heading">
      <h3 id="health-interview-heading">医師の面接指導の申出</h3>
      <p>
        {months.length > 0
          ? "週40時間を超えて働いた時間が、月80時間を超えました。疲労がたまっていれば、医師の面接指導を申し出られます（労働安全衛生法第66条の8）。"
          : "申し出た医師の面接指導の受付の状況です。"}
        申し出たことと日付は、画面と知らせでは人事・労務だけに出て、上長と経営者には出ません。ただし、操作の記録として監査ログとデータの書き出しに残り、システム管理者と監査役も見られます。面接の結果はここには残しません。
      </p>
      {months.map((month) => (
        <button key={month} type="button" onClick={() => request(month)}>
          {month}分の面接指導を申し出る
        </button>
      ))}
      {status && <p role="status">{status}</p>}
      {mine.length > 0 && (
        <ul aria-label="自分の面接指導の申出">
          {mine.map((r) => (
            <li key={r.id}>
              {r.month}分：{r.requestedOn}に申出
              {r.acceptedOn === undefined
                ? "。人事・労務の受付待ち"
                : `。${r.acceptedOn}に人事・労務が受付`}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * 人事・労務が、医師の面接指導の申出を受け付ける。人事・労務の権限がある人だけに出す
 * 要件 F-13、受け入れ基準 AC-F31、AC-F32。労働安全衛生規則第52条の3
 */
export function HealthInterviewInbox({ state, user, onError }: Props) {
  const { dependencies } = state;
  if (!user.roles.includes("hr")) return null;
  const employees = dependencies.repositories.employees.list();
  const nameOf = (id: string) => employees.find((e) => e.id === id)?.name ?? id;
  const requests = healthInterviewRequestsFor(dependencies, user);

  return (
    <section aria-labelledby="health-inbox-heading">
      <h3 id="health-inbox-heading">医師の面接指導の申出</h3>
      {requests.length === 0 ? (
        <p>申出はありません。</p>
      ) : (
        <TableScroll label="医師の面接指導の申出">
          <table>
            <caption>医師の面接指導の申出</caption>
            <thead>
              <tr>
                <th>従業員</th>
                <th>80時間を超えた月</th>
                <th>申出の日</th>
                <th>受付</th>
              </tr>
            </thead>
            <tbody>
              {requests.map((r) => (
                <tr key={r.id}>
                  <td>
                    {r.employeeId} {nameOf(r.employeeId)}
                  </td>
                  <td>{r.month}</td>
                  <td>{r.requestedOn}</td>
                  <td>
                    {r.acceptedOn ?? (
                      <button
                        type="button"
                        onClick={() =>
                          onError(
                            state.run(() =>
                              acceptHealthInterview(dependencies, user, r.id),
                            ),
                          )
                        }
                      >
                        {r.employeeId}の申出を受け付ける
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
      <p className="hint">
        受け付けたら、遅滞なく（おおむね1か月以内に）医師の面接指導を手配します。面接の結果と医師の意見は、会社で別に記録し5年保存します（労働安全衛生規則第52条の3、第52条の6）。
      </p>
    </section>
  );
}
