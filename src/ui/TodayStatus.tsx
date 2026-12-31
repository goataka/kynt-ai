import { useEffect, useMemo, useRef, useState } from "react";
import {
  toBusinessDate,
  toBusinessTime,
  timeOnWorkDate,
} from "../domain/business-date";
import type { Employee } from "../domain/employee";
import { TodayState } from "../domain/today-status";
import { todayStatusOf, type TodayPerson } from "../usecases/status-summary";
import { LongHint } from "./LongHint";
import { PersonTimesheet } from "./PersonTimesheet";
import { ignoreRepeatedPress } from "./press-guard";
import { DayLabel } from "./DayLabel";
import { TableScroll } from "./TableScroll";
import type { AppState } from "./useAppState";
import { useMediaQuery } from "./useMediaQuery";

/** 一度に出す人数。1000人の会社でも、開いた時に待たせない */
const pageSize = 50;

const stateClassNames: Readonly<Record<TodayState, string>> = {
  working: "day-mark today-working",
  onBreak: "day-mark today-working",
  left: "day-mark",
  notYet: "day-mark today-not-yet",
  onLeave: "day-mark",
  dayOff: "day-mark",
};

type Row = TodayPerson & Readonly<{ state: TodayState; label: string }>;

/**
 * 今日の出勤の状況。1人を1行にし、始業を過ぎても打刻の無い人を先に出す。AC-M04、AC-M09
 * 利用者：始業の後に、だれがまだ来ていないかを確かめる上長（P-03）と人事・労務（P-02）
 */
export function TodayStatus({
  state,
  user,
  who,
}: Readonly<{ state: AppState; user: Employee; who: string }>) {
  const { dependencies } = state;
  const isPhone = useMediaQuery("(max-width: 600px)");
  const [selected, setSelected] = useState<TodayState>();
  const [query, setQuery] = useState("");
  const [department, setDepartment] = useState("");
  const [shown, setShown] = useState(pageSize);
  // 「さらに見る」は出し切ると消えるので、足した初めの人へキーボードの位置を移す（AC-K32）
  const [firstAdded, setFirstAdded] = useState<string>();
  const addedRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (firstAdded !== undefined)
      addedRef.current?.focus({ preventScroll: true });
  }, [firstAdded]);
  const { revision, externalChanges } = state;
  // 開いた時か、打刻などのデータが変わった時の状況を出す（AC-K21）。絞るたびに計算し直すと、1000人の会社で待たせる
  const { now, groups } = useMemo(
    () => ({
      now: dependencies.now(),
      groups: todayStatusOf(dependencies, user),
    }),
    [dependencies, user, revision, externalChanges],
  );
  const today = toBusinessDate(now);
  const month = today.slice(0, "YYYY-MM".length);
  const all: readonly Row[] = groups
    .flatMap(({ state: to, label, people }) =>
      people.map((person) => ({ ...person, state: to, label })),
    )
    .toSorted((a, b) => Number(b.isLate) - Number(a.isLate));
  const word = query.trim();
  const matched = all.filter(
    (row) =>
      (selected === undefined || row.state === selected) &&
      (row.employeeId.includes(word) || row.name.includes(word)) &&
      (department === "" || row.department === department),
  );
  const rows = matched.slice(0, shown);
  const rest = matched.length - rows.length;
  /** 絞りを変えたら、初めの人から出し直す */
  const narrow = (change: () => void) => {
    change();
    setShown(pageSize);
    setFirstAdded(undefined);
  };
  /** 前の日に出勤して続く勤務は、今日の時刻と見間違えないよう「前日」を付ける */
  const timeText = (instant: string | undefined) =>
    instant === undefined
      ? ""
      : toBusinessDate(instant) < today
        ? `前日${toBusinessTime(instant)}`
        : timeOnWorkDate(instant, today);
  const cellsOf = (row: Row) => ({
    ref: row.employeeId === firstAdded ? addedRef : undefined,
    name: (
      <PersonTimesheet employeeId={row.employeeId} month={month}>
        {`${row.name}（${row.employeeId}）`}
      </PersonTimesheet>
    ),
    state: <span className={stateClassNames[row.state]}>{row.label}</span>,
    late: row.isLate && (
      <span className="day-mark day-mark-attention">始業を過ぎた</span>
    ),
    clockIn: timeText(row.clockIn),
    clockOut: timeText(row.clockOut),
  });
  const title = `今日（${today}）の、${who}の出勤の状況`;

  return (
    <>
      <p className="today-at">
        <DayLabel date={today} /> {toBusinessTime(now.toISOString())} の状況
      </p>
      <div
        className="stage-filter today-filter"
        role="group"
        aria-label="今の状況で絞る"
      >
        {groups.map(({ state: to, label, people }) => (
          <button
            key={to}
            type="button"
            aria-pressed={to === selected}
            onClick={() =>
              narrow(() => setSelected(to === selected ? undefined : to))
            }
          >
            <span className="stage-name">{label}</span>
            <span className="stage-count">
              {people.length}
              <span className="stage-unit">人</span>
            </span>
          </button>
        ))}
      </div>
      <div className="list-filters today-search">
        <label>
          番号か氏名
          <input
            type="search"
            value={query}
            onChange={(e) => narrow(() => setQuery(e.target.value))}
          />
        </label>
        <label>
          所属
          <select
            value={department}
            onChange={(e) => narrow(() => setDepartment(e.target.value))}
          >
            <option value="">すべて</option>
            {[...new Set(all.map((row) => row.department))]
              .toSorted()
              .map((name) => (
                <option key={name}>{name}</option>
              ))}
          </select>
        </label>
      </div>
      {matched.length === 0 ? (
        <div>当てはまる人はいません。</div>
      ) : isPhone ? (
        <ul className="today-people" aria-label={title}>
          {rows.map((row) => {
            const cells = cellsOf(row);
            const times = [cells.clockIn, cells.clockOut].filter(Boolean);
            return (
              <li
                key={row.employeeId}
                ref={cells.ref as React.RefObject<HTMLLIElement> | undefined}
                tabIndex={cells.ref && -1}
                data-late={row.isLate || undefined}
              >
                <span>
                  {cells.name}
                  <span className="today-department hint">
                    {row.department}
                  </span>
                </span>
                <span className="today-end">
                  {cells.state}
                  {cells.late}
                </span>
                {(times.length > 0 || row.plan) && (
                  <span className="today-wide hint">
                    {[times.join(" から "), row.plan && `予定 ${row.plan}`]
                      .filter(Boolean)
                      .join("、")}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <TableScroll label={title}>
          <table className="today-table">
            <caption className="sr-only">{title}</caption>
            <thead>
              <tr>
                <th>氏名</th>
                <th>所属</th>
                <th>今</th>
                <th className="num">出勤</th>
                <th className="num">退勤</th>
                <th>予定</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const cells = cellsOf(row);
                return (
                  <tr
                    key={row.employeeId}
                    ref={
                      cells.ref as
                        React.RefObject<HTMLTableRowElement> | undefined
                    }
                    tabIndex={cells.ref && -1}
                    data-late={row.isLate || undefined}
                  >
                    <td>{cells.name}</td>
                    <td>{row.department}</td>
                    <td>
                      {cells.state} {cells.late}
                    </td>
                    <td className="num">{cells.clockIn}</td>
                    <td className="num">{cells.clockOut}</td>
                    <td>{row.plan}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableScroll>
      )}
      {rest > 0 && (
        <button
          type="button"
          onClick={(event) => {
            // 押した所には、足した人の名前のボタンが来る
            ignoreRepeatedPress(event);
            setFirstAdded(matched[shown]?.employeeId);
            setShown((count) => count + pageSize);
          }}
        >
          さらに{Math.min(rest, pageSize)}人を見る（残り{rest}人）
        </button>
      )}
      <LongHint summary="今日の打刻と、承認された休暇や休業の期間で分けます。開いた時の状況です。">
        代休と、育児休業や休職などの期間も休暇に入ります。半休と時間単位の年休の人も、打刻が無ければ休暇に入ります。タブを開き直すと新しくなります。「始業を過ぎた」は、始業の時刻が決まっている人だけに付きます。休日、シフトの割り当てが無い日、出勤する曜日の決まっていない短い日数の人は、打刻が無ければ未出勤に入れず休日に出します。
      </LongHint>
    </>
  );
}
