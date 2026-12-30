import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { weekdayNames, weekdayOf } from "../domain/calendar";
import { toBusinessDate } from "../domain/business-date";
import type { Employee } from "../domain/employee";
import { patternLabelOf } from "../domain/shift";
import type { ShiftPattern } from "../domain/work-style";
import {
  shiftBandOf,
  shiftHeadcountsOf,
  shiftTeamRowsOf,
  shortPatternNamesOf,
  type ShiftTeamDay,
} from "../usecases/shift-team";
import { TableScroll } from "./TableScroll";
import type { AppState } from "./useAppState";

/** 1回に出す人数。1000人の会社でも表が重くならないようにする */
const pageSize = 50;
/** はじめから出しておく注意の数。残りは畳む */
const shownWarnings = 5;

const allPeople = "すべて";
const myReports = "自分の部下";

type Props = Readonly<{
  state: AppState;
  user: Employee;
  employees: readonly Employee[];
  month: string;
  /** 氏名を押した時は人だけ、注意のある日を押した時は日も渡す */
  onOpen: (employeeId: string, date?: string) => void;
}>;

const dayLabelOf = (date: string) =>
  `${Number(date.slice(5, 7))}/${Number(date.slice(8))}（${weekdayNames[weekdayOf(date)]}）`;

const hoursOf = (minutes: number) =>
  `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;

/** 全員のシフトの1か月の表。縦に人、横に日。要件 B-02、UC-12、AC-B44 */
export function ShiftTeamTable({
  state,
  user,
  employees,
  month,
  onOpen,
}: Props) {
  const { dependencies, revision, externalChanges } = state;
  const today = toBusinessDate(dependencies.now());
  const groups = useMemo(
    () => groupsOf(user, employees),
    // 従業員の一覧は開くたびに作り直すので、保存の回数と、ほかのタブで変わった回数で見分ける（AC-K21）
    [user, month, revision, externalChanges],
  );
  const [chosen, setChosen] = useState<string>();
  const group =
    chosen !== undefined && groups.has(chosen)
      ? chosen
      : ([...groups.keys()][0] ?? allPeople);
  const members = groups.get(group) ?? [];
  const [limit, setLimit] = useState(pageSize);
  // 注意は、休息の不足や18歳未満など見落とすと困るものなので、表に出していない人の分も調べる
  const { allRows, counts } = useMemo(
    () => ({
      allRows: shiftTeamRowsOf(dependencies, members, month),
      counts: shiftHeadcountsOf(dependencies, members, month),
    }),
    [groups, group, month, today],
  );
  const rows = allRows.slice(0, limit);
  const dates = rows[0]?.days.map(({ date }) => date) ?? [];
  const patterns = usedPatternsOf(rows.flatMap(({ days }) => days));
  const shortNames = shortPatternNamesOf(patterns.map(({ name }) => name));
  const warnings = allRows.flatMap(({ employee, days }) =>
    days
      .filter(({ warnings }) => warnings.length > 0)
      .map((day) => ({ employee, day })),
  );
  const hasOnCall = rows.some(({ days }) => days.some(({ onCall }) => onCall));
  // 横に動かす幅では、今日の列が見える所から始める
  const todayRef = useRef<HTMLTableCellElement>(null);
  useLayoutEffect(() => {
    const cell = todayRef.current;
    const frame = cell?.closest<HTMLElement>(".table-scroll");
    const names = cell?.parentElement?.firstElementChild;
    if (!cell || !frame || !names) return;
    frame.scrollLeft =
      cell.offsetLeft - names.getBoundingClientRect().width - cell.offsetWidth;
  }, [month, group]);

  return (
    <div className="shift-team">
      <div className="shift-team-tools">
        {groups.size > 1 && (
          <label>
            表に出す人
            <select
              value={group}
              onChange={(event) => {
                setLimit(pageSize);
                setChosen(event.target.value);
              }}
            >
              {[...groups].map(([name, people]) => (
                <option key={name} value={name}>
                  {name}（{people.length}人）
                </option>
              ))}
            </select>
          </label>
        )}
        {patterns.length > 0 && (
          <ul className="shift-key" aria-label="勤務パターンの見本">
            {patterns.map((pattern) => (
              <li key={patternLabelOf(pattern)}>
                <span className="shift-chip" data-band={shiftBandOf(pattern)}>
                  {pattern.name}
                </span>
                {pattern.startTime}から{pattern.endTime}
              </li>
            ))}
            {hasOnCall && (
              <li>
                <span
                  className="shift-chip"
                  data-on-call=""
                  aria-hidden="true"
                />
                オンコールの待機
              </li>
            )}
          </ul>
        )}
      </div>
      <TableScroll label={`${month}の全員の表`}>
        <table className="shift-team-table">
          <caption className="sr-only">{`${month}の全員の表`}</caption>
          <thead>
            <tr>
              <th scope="col">氏名と所定</th>
              {dates.map((date, index) => (
                <th
                  key={date}
                  scope="col"
                  ref={date === today ? todayRef : undefined}
                  aria-current={date === today ? "date" : undefined}
                  data-sunday={weekdayOf(date) === 0 ? "" : undefined}
                >
                  <span className="sr-only">{dayLabelOf(date)}</span>
                  <span aria-hidden="true">
                    {columnDayOf(date, index)}
                    <br />
                    {weekdayNames[weekdayOf(date)]}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ employee, styleName, scheduledMinutes, days }) => (
              <tr key={employee.id}>
                <th scope="row">
                  <button
                    type="button"
                    className="person-link"
                    aria-label={`${employee.name}のシフトを割り当てる`}
                    onClick={() => onOpen(employee.id)}
                  >
                    {employee.name}
                  </button>
                  <span className="shift-team-sub">
                    {hoursOf(scheduledMinutes)}
                    <span className="shift-team-style">　{styleName}</span>
                  </span>
                </th>
                {days.map((day) => (
                  <ShiftCell key={day.date} day={day} shortNames={shortNames} />
                ))}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">入っている人数</th>
              {counts.map((count, index) => (
                <td key={dates[index]}>{count}</td>
              ))}
            </tr>
          </tfoot>
        </table>
      </TableScroll>
      {members.length > limit && (
        <button type="button" onClick={() => setLimit(limit + pageSize)}>
          続きの人を出す（あと{members.length - limit}人）
        </button>
      )}
      {warnings.length > 0 && (
        <div className="shift-warnings">
          <h3>注意のある日 {warnings.length}件</h3>
          <WarningList
            items={warnings.slice(0, shownWarnings)}
            onOpen={onOpen}
          />
          {warnings.length > shownWarnings && (
            <details>
              <summary>ほかの{warnings.length - shownWarnings}件</summary>
              <WarningList
                items={warnings.slice(shownWarnings)}
                onOpen={onOpen}
              />
            </details>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * 表に出す人の分け方。直属の部下がいる人は、はじめに自分の部下だけを出す
 * 人事・労務のように全員を見る人は、すべてと、所属ごと
 */
function groupsOf(user: Employee, employees: readonly Employee[]) {
  const groups = new Map<string, readonly Employee[]>();
  const mine = employees.filter(({ managerId }) => managerId === user.id);
  if (mine.length > 0 && mine.length < employees.length)
    groups.set(myReports, mine);
  groups.set(allPeople, employees);
  const departments = [...new Set(employees.map((e) => e.department))];
  if (departments.length > 1)
    departments.forEach((department) =>
      groups.set(
        department === "" ? "所属なし" : department,
        employees.filter((e) => e.department === department),
      ),
    );
  return groups;
}

/** 表に出ている勤務パターン。始業の早い順 */
const usedPatternsOf = (days: readonly ShiftTeamDay[]) =>
  [
    ...new Map(
      days.flatMap(({ pattern }): [string, ShiftPattern][] =>
        pattern ? [[patternLabelOf(pattern), pattern]] : [],
      ),
    ).values(),
  ].sort((a, b) => a.startTime.localeCompare(b.startTime));

/** 列の見出しの日。締めの期間が月をまたぐ時は、期間の初めと1日に月も添える */
const columnDayOf = (date: string, index: number) => {
  const day = Number(date.slice(8));
  const first = index === 0 && day !== 1;
  return first || (index > 0 && day === 1)
    ? `${Number(date.slice(5, 7))}/${day}`
    : day;
};

function ShiftCell({
  day: { pattern, onCall, holiday, assignable, warnings },
  shortNames,
}: Readonly<{
  day: ShiftTeamDay;
  shortNames: ReadonlyMap<string, string>;
}>) {
  const spoken = [
    pattern ? patternLabelOf(pattern) : assignable ? "なし" : "対象外",
    ...(onCall ? ["オンコールの待機"] : []),
    ...(warnings.length > 0 ? [`注意：${warnings.join("、")}`] : []),
  ].join("、");
  return (
    <td data-off={holiday || !assignable ? "" : undefined}>
      <span className="sr-only">{spoken}</span>
      <span
        aria-hidden="true"
        className="shift-chip"
        data-band={pattern && shiftBandOf(pattern)}
        data-on-call={onCall ? "" : undefined}
        data-warning={warnings.length > 0 ? "" : undefined}
      >
        {pattern ? shortNames.get(pattern.name) : assignable ? "–" : ""}
      </span>
    </td>
  );
}

function WarningList({
  items,
  onOpen,
}: Readonly<{
  items: readonly Readonly<{ employee: Employee; day: ShiftTeamDay }>[];
  onOpen: Props["onOpen"];
}>) {
  return (
    <ul>
      {items.map(({ employee, day }) => (
        <li key={`${employee.id}:${day.date}`}>
          <button
            type="button"
            className="person-link"
            onClick={() => onOpen(employee.id, day.date)}
          >
            {employee.name}　{dayLabelOf(day.date)}
          </button>
          {day.warnings.join("、")}
        </li>
      ))}
    </ul>
  );
}
