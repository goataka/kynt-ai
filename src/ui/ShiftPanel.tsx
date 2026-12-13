import { useState } from "react";
import { dayTypeLabels, dayTypeOf } from "../domain/calendar";
import type { Employee } from "../domain/employee";
import { patternLabelOf } from "../domain/shift";
import {
  canAssignShiftsOf,
  saveShiftMonth,
  shiftEmployeesFor,
  shiftMonthOf,
} from "../usecases/shifts";
import { currentMonthOf } from "../usecases/monthly-close";
import type { AppState } from "./useAppState";
import { canSeeWorkStyles } from "./WorkStylesPanel";

type Props = Readonly<{
  state: AppState;
  user: Employee;
  onError: (message: string | undefined) => void;
}>;

/** シフトの画面を開ける人。人事・労務、システム管理者と、だれかの承認者 */
export function canSeeShifts(
  user: Employee,
  employees: readonly Employee[],
  today: string,
) {
  return employees.some((employee) =>
    canAssignShiftsOf(user, employee, employees, today),
  );
}

/** シフトの割り当て。要件 B-02、受け入れ基準 AC-B05 */
export function ShiftPanel({ state, user, onError }: Props) {
  const [month, setMonth] = useState(() => currentMonthOf(state.dependencies));
  const targets = shiftEmployeesFor(state.dependencies, user, month);
  const [targetId, setTargetId] = useState<string>();
  const target = targets.find(({ id }) => id === targetId) ?? targets[0];
  const [status, setStatus] = useState<string>();

  return (
    <section aria-labelledby="shift-heading">
      <h2 id="shift-heading">シフト</h2>
      <p>
        勤務形態がシフトの人に、日ごとに勤務パターンを割り当てます。割り当てた日は、そのパターンの始業、終業、休憩で所定労働時間を決めます。割り当ての無い日は、勤務形態の所定で計算します。休日は会社の休日で決めます。
      </p>
      <label>
        月
        <input
          type="month"
          value={month}
          onChange={(event) => {
            setStatus(undefined);
            setMonth(event.target.value);
          }}
        />
      </label>
      {status && <p role="status">{status}</p>}
      {target === undefined ? (
        <p>この月に勤務形態がシフトの人はいません。</p>
      ) : (
        <>
          <label>
            対象の人
            <select
              value={target.id}
              onChange={(event) => {
                setStatus(undefined);
                setTargetId(event.target.value);
              }}
            >
              {targets.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.id} {e.name}
                </option>
              ))}
            </select>
          </label>
          <ShiftMonthForm
            key={`${target.id}:${month}:${state.revision}`}
            state={state}
            employee={target}
            month={month}
            canEditPatterns={canSeeWorkStyles(user)}
            onSave={(patternIds) => {
              let count = 0;
              const message = state.run(() => {
                count = saveShiftMonth(state.dependencies, user, {
                  employeeId: target.id,
                  month,
                  patternIds,
                });
              });
              onError(message);
              if (message === undefined) {
                setStatus(
                  `${target.name}さんの${month}のシフトを保存しました（${count}日を変えました）。`,
                );
              }
            }}
          />
        </>
      )}
    </section>
  );
}

type FormProps = Readonly<{
  state: AppState;
  employee: Employee;
  month: string;
  /** 勤務パターンを足せる人か。足せない人には、頼む相手を示す */
  canEditPatterns: boolean;
  onSave: (patternIds: Readonly<Record<string, string>>) => void;
}>;

function ShiftMonthForm({
  state,
  employee,
  month,
  canEditPatterns,
  onSave,
}: FormProps) {
  const { period, style, patterns, days } = shiftMonthOf(
    state.dependencies,
    employee,
    month,
  );
  const { calendar } = state.dependencies.repositories.settings.get();
  const [patternIds, setPatternIds] = useState<Record<string, string>>(() =>
    Object.fromEntries(days.map(({ date, patternId }) => [date, patternId])),
  );

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSave(patternIds);
      }}
    >
      <p>
        勤務形態：{style.name}。集計期間：{period.first}から{period.last}
      </p>
      {patterns.length === 0 && (
        <p>
          {canEditPatterns
            ? "この勤務形態には勤務パターンがありません。勤務形態のタブで足してください。"
            : "この勤務形態には勤務パターンがありません。人事・労務に、勤務形態のタブで足すよう頼んでください。"}
        </p>
      )}
      <div className="table-scroll">
        <table>
          <caption>{`${employee.name}さんの${month}のシフト`}</caption>
          <thead>
            <tr>
              <th>日付</th>
              <th>区分</th>
              <th>勤務パターン</th>
            </tr>
          </thead>
          <tbody>
            {days.map(({ date }) => (
              <tr key={date}>
                <td>{date}</td>
                <td>{dayTypeLabels[dayTypeOf(date, calendar)]}</td>
                <td>
                  <select
                    aria-label={`${date}の勤務パターン`}
                    value={patternIds[date] ?? ""}
                    onChange={(event) =>
                      setPatternIds((current) => ({
                        ...current,
                        [date]: event.target.value,
                      }))
                    }
                  >
                    <option value="">なし</option>
                    {patterns.map((pattern) => (
                      <option key={pattern.id} value={pattern.id}>
                        {patternLabelOf(pattern)}
                      </option>
                    ))}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button type="submit">シフトを保存する</button>
    </form>
  );
}
