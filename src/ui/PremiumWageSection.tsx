import { useState, type FormEvent } from "react";
import type { Employee } from "../domain/employee";
import { premiumPercents } from "../domain/premium-wage";
import { canManageClosing } from "../usecases/payroll";
import { premiumWageRowsOf, recordHourlyWage } from "../usecases/premium-wage";
import { TableScroll } from "./TableScroll";
import type { AppState } from "./useAppState";
import { LongHint } from "./LongHint";

type Props = Readonly<{
  state: AppState;
  user: Employee;
  month: string;
  onError: (message: string | undefined) => void;
}>;

const yen = (value: number | undefined) =>
  value === undefined ? "" : `${value.toLocaleString("ja-JP")}円`;

/**
 * 割増賃金の割増の分。人事・労務、給与の担当、システム管理者が、締めのタブで見る。要件 C-06、受け入れ基準 AC-C31 から AC-C33
 * 1時間あたりの賃金を入れる欄は、人事・労務とシステム管理者だけに出す。給与の担当は見るだけ。要件 K-32、受け入れ基準 AC-K67
 */
export function PremiumWageSection({ state, user, month, onError }: Props) {
  const { dependencies } = state;
  const rows = premiumWageRowsOf(dependencies, user, month);
  const [employeeId, setEmployeeId] = useState("");
  const selectedId = rows.some((r) => r.employeeId === employeeId)
    ? employeeId
    : (rows[0]?.employeeId ?? "");
  // 賃金を入れていない人は表に並べず、人数と名前だけを添える。要件 C-06、受け入れ基準 AC-C43
  const registered = rows.filter((r) => r.hourlyWage !== undefined);
  const unregistered = rows.filter((r) => r.hourlyWage === undefined);
  const [wage, setWage] = useState("");
  const [status, setStatus] = useState<string | undefined>(undefined);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const value = wage.trim() === "" ? undefined : Number(wage);
    const error = state.run(() =>
      recordHourlyWage(dependencies, user, selectedId, value),
    );
    onError(error);
    setStatus(
      error === undefined
        ? value === undefined
          ? `${selectedId}の1時間あたりの賃金を消しました。`
          : `${selectedId}の1時間あたりの賃金を${value}円にしました。`
        : undefined,
    );
  };

  return (
    <section aria-labelledby="premium-wage-heading">
      <h3 id="premium-wage-heading">割増賃金の割増の分</h3>
      <LongHint summary="給与向けの集計の時間に、1時間あたりの賃金を掛けた割増の分です。この実証版には架空の金額だけを入れてください。">
        時間外は
        {premiumPercents.overtime}%、月60時間を超えた時間外は
        {premiumPercents.overSixtyHours}%、法定休日は
        {premiumPercents.legalHoliday}%、深夜は{premiumPercents.night}
        %で、深夜は時間外と休日の割増に足します。時間外と休日の時間の通常の賃金（100%）の分は入れていません。1時間あたりの賃金は、家族手当、通勤手当、住宅手当などを除いた賃金から出します。円未満は月の合計で四捨五入します（労働基準法第37条）。
      </LongHint>
      {canManageClosing(user) && (
        <form onSubmit={submit}>
          <fieldset>
            <legend>1時間あたりの賃金</legend>
            <label>
              賃金を入れる従業員
              <select
                value={selectedId}
                onChange={(e) => setEmployeeId(e.target.value)}
              >
                {rows.map((r) => (
                  <option key={r.employeeId} value={r.employeeId}>
                    {`${r.employeeId} ${r.name}${r.hourlyWage === undefined ? "（未登録）" : ""}`}
                  </option>
                ))}
              </select>
            </label>
            <label>
              1時間あたりの賃金（円）
              <input
                type="number"
                min={1}
                value={wage}
                onChange={(e) => setWage(e.target.value)}
              />
            </label>
            <button type="submit">1時間あたりの賃金を登録する</button>
          </fieldset>
        </form>
      )}
      {status && <p role="status">{status}</p>}
      {registered.length === 0 ? (
        <p>1時間あたりの賃金を入れた人は、まだいません。</p>
      ) : (
        <TableScroll label={`${month}分の割増賃金の割増の分`}>
          <table>
            <caption>{month}分の割増賃金の割増の分</caption>
            <thead>
              <tr>
                <th>番号</th>
                <th>氏名</th>
                <th>1時間あたりの賃金</th>
                <th>時間外（{premiumPercents.overtime}%）</th>
                <th>60時間超（{premiumPercents.overSixtyHours}%）</th>
                <th>法定休日（{premiumPercents.legalHoliday}%）</th>
                <th>深夜（{premiumPercents.night}%）</th>
                <th>合計</th>
              </tr>
            </thead>
            <tbody>
              {registered.map(({ employeeId, name, hourlyWage, amounts }) => (
                <tr key={employeeId}>
                  <td>{employeeId}</td>
                  <td>{name}</td>
                  <td>{yen(hourlyWage)}</td>
                  <td>{yen(amounts?.overtime)}</td>
                  <td>{yen(amounts?.overSixtyHours)}</td>
                  <td>{yen(amounts?.legalHoliday)}</td>
                  <td>{yen(amounts?.night)}</td>
                  <td>{yen(amounts?.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
      {unregistered.length > 0 && (
        <details className="form-disclosure">
          <summary>
            {`1時間あたりの賃金が未登録の人（${unregistered.length}人）`}
          </summary>
          <p>
            {unregistered.map((r) => `${r.employeeId} ${r.name}`).join("、")}
          </p>
        </details>
      )}
    </section>
  );
}
