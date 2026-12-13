import { useState, type FormEvent } from "react";
import { toBusinessDate } from "../domain/business-date";
import { closingPeriodOf, latestClosingDay } from "../domain/closing";
import type { Employee } from "../domain/employee";
import {
  canExportPayroll,
  payrollColumns,
  payrollRowsOf,
  toPayrollCsv,
} from "../usecases/payroll";
import { saveClosingDay } from "../usecases/settings";
import type { AppState } from "./useAppState";

type Props = Readonly<{
  state: AppState;
  user: Employee;
  onError: (message: string | undefined) => void;
}>;

/** 月の締めと給与向けの出力を見られる人。要件 G-01 から G-04 */
export const canSeeClosing = canExportPayroll;

const monthLength = "YYYY-MM".length;
const monthEnd = "end";

function downloadCsv(fileName: string, content: string) {
  const url = URL.createObjectURL(
    new Blob([content], { type: "text/csv;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

export function ClosingPanel({ state, user, onError }: Props) {
  const today = toBusinessDate(state.dependencies.now());
  const [month, setMonth] = useState(today.slice(0, monthLength));
  const { closingDay } = state.dependencies.repositories.settings.get();
  const period = closingPeriodOf(month, closingDay);
  const rows = payrollRowsOf(state.dependencies, user, month);

  return (
    <section aria-labelledby="closing-heading">
      <h2 id="closing-heading">月の締めと給与向けの出力</h2>
      <ClosingDayForm state={state} user={user} onError={onError} />
      <label>
        対象月
        <input
          type="month"
          value={month}
          onChange={(event) => setMonth(event.target.value)}
        />
      </label>
      <p>
        集計期間：{period.first}から{period.last}
      </p>
      <button
        type="button"
        onClick={() =>
          downloadCsv(`kynt-ai-payroll-${month}.csv`, toPayrollCsv(rows))
        }
      >
        給与向けのCSVを書き出す
      </button>
      <div className="table-scroll">
        <table>
          <caption>{month}分の給与向けの集計（時間は分）</caption>
          <thead>
            <tr>
              {payrollColumns.map(([label]) => (
                <th key={label}>{label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.employeeId}>
                {payrollColumns.map(([label, key]) => (
                  <td key={label}>{row[key]}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ClosingDayForm({ state, user, onError }: Props) {
  const current = state.dependencies.repositories.settings.get().closingDay;
  const [value, setValue] = useState(
    current === undefined ? monthEnd : String(current),
  );
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onError(
      state.run(() =>
        saveClosingDay(
          state.dependencies,
          user,
          value === monthEnd ? undefined : Number(value),
        ),
      ),
    );
  };
  return (
    <form onSubmit={submit}>
      <label>
        締め日
        <select value={value} onChange={(e) => setValue(e.target.value)}>
          <option value={monthEnd}>月末</option>
          {Array.from({ length: latestClosingDay }, (_, i) => i + 1).map(
            (day) => (
              <option key={day} value={String(day)}>
                {day}日
              </option>
            ),
          )}
        </select>
      </label>
      <button type="submit">締め日を決める</button>
    </form>
  );
}
