import { useState, type FormEvent } from "react";
import { isDateText, toBusinessDate } from "../domain/business-date";
import {
  HealthMeasureKind,
  healthMeasureKindLabels,
  maxHealthMeasureDetailLength,
} from "../domain/health-measure";
import {
  canRecordHealthMeasures,
  discretionaryEmployeesOn,
  healthMeasuresFor,
  recordHealthMeasure,
} from "../usecases/health-measure";
import type { Employee } from "../domain/employee";
import {
  acceptHealthInterview,
  healthInterviewRequestsFor,
  requestableMonthsOf,
  requestHealthInterview,
} from "../usecases/health-interview";
import type { AppState } from "./useAppState";
import { TableScroll } from "./TableScroll";
import { LongHint } from "./LongHint";
import { useRepeatedSubmit } from "./useRepeatedSubmit";

type Props = Readonly<{
  state: AppState;
  user: Employee;
  onError: (message: string | undefined) => void;
}>;

/**
 * 本人の、医師の面接指導の申出。月80時間を超えた月がある時か、申し出たことがある時に申し出のボタンと状況を出す。無い時も入口の案内を出す
 * 要件 F-13、受け入れ基準 AC-F30。労働安全衛生法第66条の8
 */
export function HealthInterviewRequestSection({ state, user, onError }: Props) {
  const { dependencies } = state;
  const [status, setStatus] = useState<string | undefined>(undefined);
  const months = requestableMonthsOf(dependencies, user);
  const mine = healthInterviewRequestsFor(dependencies, user).filter(
    (r) => r.employeeId === user.id,
  );
  // 申し出られる月が無い時も、どこから申し出られるかを出す。入口が見つからないと言われたため。D-049、AC-F37
  if (months.length === 0 && mine.length === 0) {
    return (
      <section aria-labelledby="health-interview-heading">
        <h3 id="health-interview-heading">医師の面接指導の申出</h3>
        <p className="hint">
          週40時間を超えて働いた時間が、月80時間を超えた月があり、疲労がたまっていれば、ここから医師の面接指導を申し出られます（労働安全衛生法第66条の8）。今は申し出られる月はありません。
        </p>
      </section>
    );
  }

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
      {months.length > 0 && (
        <div className="buttons">
          {months.map((month) => (
            <button key={month} type="button" onClick={() => request(month)}>
              {month}分の面接指導を申し出る
            </button>
          ))}
        </div>
      )}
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

/**
 * 人事・労務が、裁量労働の人に行った健康・福祉確保措置を記録し、一覧で見る。人事・労務の権限がある人だけに出す
 * 要件 C-13、受け入れ基準 AC-C40、対応表 L-63
 * 利用者：措置をいつ誰に行ったかを表計算で残している人事・労務
 */
export function HealthMeasureSection({ state, user, onError }: Props) {
  const { dependencies } = state;
  const today = toBusinessDate(dependencies.now());
  const [date, setDate] = useState(today);
  const [employeeId, setEmployeeId] = useState("");
  const [kind, setKind] = useState<string>(HealthMeasureKind.restInterval);
  const [detail, setDetail] = useState("");
  const [status, setStatus] = useState<string | undefined>(undefined);
  const { isRepeated, remember } = useRepeatedSubmit();
  if (!canRecordHealthMeasures(user)) return null;
  const targets = isDateText(date)
    ? discretionaryEmployeesOn(dependencies, date)
    : [];
  const employees = dependencies.repositories.employees.list();
  const nameOf = (id: string) => employees.find((e) => e.id === id)?.name ?? id;
  const records = healthMeasuresFor(dependencies, user);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    // 補足は記録した後に空にするので、比べる中身に入れない
    const content = { employeeId, date, kind };
    if (detail === "" && isRepeated(content)) return;
    const error = state.run(() =>
      recordHealthMeasure(dependencies, user, {
        employeeId: employeeId || (targets[0]?.id ?? ""),
        date,
        kind,
        detail,
      }),
    );
    onError(error);
    if (error === undefined) {
      setDetail("");
      remember(content);
      setStatus(
        `${date}の${healthMeasureKindLabels[kind as HealthMeasureKind]}を記録しました。`,
      );
    } else {
      setStatus(undefined);
    }
  };

  return (
    <section aria-labelledby="health-measure-heading">
      <h3 id="health-measure-heading">
        裁量労働の人の健康・福祉確保措置の記録
      </h3>
      <LongHint
        summary={
          "措置を、いつ誰に行ったかを残します。補足に病名などの心身の状態は書かないでください。"
        }
      >
        記録は協定や決議の有効期間中とその後も保存するので、消せません。補足には休暇の日など措置の中身だけを書きます。人事・労務だけが見られます。
      </LongHint>
      <form onSubmit={submit}>
        <label>
          措置を行った日
          <input
            type="date"
            value={date}
            max={today}
            onChange={(e) => setDate(e.target.value)}
          />
        </label>
        <label>
          裁量労働の人
          <select
            value={employeeId || (targets[0]?.id ?? "")}
            onChange={(e) => setEmployeeId(e.target.value)}
          >
            {targets.map((e) => (
              <option key={e.id} value={e.id}>
                {e.id} {e.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          措置の種類
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            {Object.entries(healthMeasureKindLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          補足（任意、{maxHealthMeasureDetailLength}文字まで）
          <input
            value={detail}
            maxLength={maxHealthMeasureDetailLength}
            onChange={(e) => setDetail(e.target.value)}
          />
        </label>
        <button type="submit" className="secondary">
          措置を記録する
        </button>
      </form>
      {status && <p role="status">{status}</p>}
      {records.length === 0 ? (
        <p>記録はまだありません。</p>
      ) : (
        <TableScroll label="健康・福祉確保措置の記録">
          <table>
            <caption>健康・福祉確保措置の記録</caption>
            <thead>
              <tr>
                <th>行った日</th>
                <th>従業員</th>
                <th>措置</th>
                <th>補足</th>
                <th>記録</th>
              </tr>
            </thead>
            <tbody>
              {records.map((r) => (
                <tr key={r.id}>
                  <td>{r.date}</td>
                  <td>
                    {r.employeeId} {nameOf(r.employeeId)}
                  </td>
                  <td>{healthMeasureKindLabels[r.kind]}</td>
                  <td>{r.detail ?? ""}</td>
                  <td>
                    {r.recordedOn} {r.recordedById}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
    </section>
  );
}
