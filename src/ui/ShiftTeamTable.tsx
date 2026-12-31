import {
  memo,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { weekdayNames, weekdayOf } from "../domain/calendar";
import { toBusinessDate } from "../domain/business-date";
import type { Employee } from "../domain/employee";
import { patternLabelOf } from "../domain/shift";
import type { ShiftPattern } from "../domain/work-style";
import {
  shiftBandOf,
  shiftHeadcountsOf,
  shiftTeamRowOf,
  shortPatternNamesOf,
  type ShiftEdits,
  type ShiftTeamDay,
  type ShiftTeamRow,
} from "../usecases/shift-team";
import { ShiftCellPicker } from "./ShiftCellPicker";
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
  /** 保存していない変更。表は、保存した割り当てに重ねて出す */
  edits: ShiftEdits;
  onEdit: (
    employeeId: string,
    date: string,
    change: Readonly<{ patternId?: string; onCall?: boolean }>,
  ) => void;
  /** 変えられないセルを押した時に、理由を伝える */
  onLocked: (reason: string) => void;
}>;

const dayLabelOf = (date: string) =>
  `${Number(date.slice(5, 7))}/${Number(date.slice(8))}（${weekdayNames[weekdayOf(date)]}）`;

const hoursOf = (minutes: number) =>
  `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;

/**
 * 全員のシフトの1か月の表。縦に人、横に日。要件 B-02、UC-12、AC-B44
 * セルを押すと、勤務パターンを選ぶ欄が開く。矢印のキーでセルを動き、Enter で開く。AC-B45
 */
export function ShiftTeamTable({
  state,
  user,
  employees,
  month,
  onOpen,
  edits,
  onEdit,
  onLocked,
}: Props) {
  const { dependencies, revision, externalChanges } = state;
  const today = toBusinessDate(dependencies.now());
  const groups = useMemo(
    () => groupsOf(user, employees),
    // 従業員の一覧は開くたびに作り直すので、保存の回数と、ほかのタブで変わった回数で見分ける（AC-K21）。日が変わった時も作り直す
    [user, month, revision, externalChanges, today],
  );
  const [chosen, setChosen] = useState<string>();
  const group =
    chosen !== undefined && groups.has(chosen)
      ? chosen
      : ([...groups.keys()][0] ?? allPeople);
  const members = groups.get(group) ?? [];
  const [limit, setLimit] = useState(pageSize);
  // 注意は、休息の不足や18歳未満など見落とすと困るものなので、表に出していない人の分も調べる
  // 1つ変えるたびに全員分を計算し直さないよう、変わっていない人の行は前の物を使う
  const cache = useRef(new Map<string, CachedRow>());
  const allRows = useMemo(() => {
    const next = new Map<string, CachedRow>();
    const list = members.map((employee) => {
      const edit = edits[employee.id];
      const before = cache.current.get(employee.id);
      const row =
        before?.groups === groups && before.edit === edit
          ? before.row
          : shiftTeamRowOf(dependencies, employee, month, edit);
      next.set(employee.id, { groups, edit, row });
      return row;
    });
    cache.current = next;
    return list;
  }, [groups, group, month, edits]);
  const counts = useMemo(
    () => shiftHeadcountsOf(dependencies, members, month, edits),
    [groups, group, month, edits],
  );
  const rows = allRows.slice(0, limit);
  const dates = rows[0]?.days.map(({ date }) => date) ?? [];
  const patterns = usedPatternsOf(rows.flatMap(({ days }) => days));
  const names = patterns.map(({ name }) => name).join("\n");
  const shortNames = useMemo(
    () => shortPatternNamesOf(names.split("\n")),
    [names],
  );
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

  // キーボードで止まるセルは1つだけ。表の中は矢印のキーで動く
  const [active, setActive] = useState<{ employeeId: string; date: string }>();
  const activeRow =
    rows.find(({ employee }) => employee.id === active?.employeeId) ?? rows[0];
  const activeDate =
    active !== undefined && dates.includes(active.date)
      ? active.date
      : dates.includes(today)
        ? today
        : dates[0];
  const [opened, setOpened] =
    useState<
      Readonly<{ employeeId: string; date: string; anchor: HTMLElement }>
    >();
  const openedRow = rows.find(
    ({ employee }) => employee.id === opened?.employeeId,
  );
  const openedDay = openedRow?.days.find(({ date }) => date === opened?.date);
  const close = (next: Element | null | undefined) => {
    setOpened(undefined);
    // 画面を送って閉じた時に、押したセルの所まで戻さない
    if (next instanceof HTMLElement)
      next.focus({ preventScroll: next === opened?.anchor });
  };
  // 行を描き直さないよう、行に渡す関数は変えずに、中身だけを新しくする
  const press = useRef<CellPress>(() => {});
  press.current = (row, day, anchor) => {
    if (day.locked !== undefined) onLocked(day.locked);
    else setOpened({ employeeId: row.employee.id, date: day.date, anchor });
  };
  const [handlers] = useState(() => ({
    onPress: ((row, day, anchor) =>
      press.current(row, day, anchor)) satisfies CellPress,
    onActive: (employeeId: string, date: string) =>
      setActive({ employeeId, date }),
  }));
  const openPerson = useRef(onOpen);
  openPerson.current = onOpen;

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
        <table className="shift-team-table" role="grid">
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
            {rows.map((row) => (
              <ShiftRow
                key={row.employee.id}
                row={row}
                activeDate={row === activeRow ? activeDate : undefined}
                openedDate={
                  row.employee.id === opened?.employeeId
                    ? opened.date
                    : undefined
                }
                shortNames={shortNames}
                onName={openPerson}
                {...handlers}
              />
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">入っている人数</th>
              {counts.map((count, index) => (
                <td key={dates[index]} role="gridcell">
                  {count}
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </TableScroll>
      {opened && openedRow && openedDay && (
        <ShiftCellPicker
          key={`${opened.employeeId}:${opened.date}`}
          employee={openedRow.employee}
          day={openedDay}
          dayLabel={dayLabelOf(opened.date)}
          patterns={openedRow.patterns}
          fixed={openedRow.fixed}
          anchor={opened.anchor}
          onPick={(patternId) => {
            onEdit(opened.employeeId, opened.date, { patternId });
            // 続けて入れられるよう、次の日のセルへ移る
            close(opened.anchor.nextElementSibling ?? opened.anchor);
          }}
          onOnCall={(onCall) =>
            onEdit(opened.employeeId, opened.date, { onCall })
          }
          onClose={() => close(opened.anchor)}
          onLeave={() => setOpened(undefined)}
        />
      )}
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

type CellPress = (
  row: ShiftTeamRow,
  day: ShiftTeamDay,
  anchor: HTMLElement,
) => void;

type CachedRow = Readonly<{
  /** 月と保存の回数が変わると作り直されるので、前の行を使えるかの印にする */
  groups: ReadonlyMap<string, readonly Employee[]>;
  edit: ShiftEdits[string] | undefined;
  row: ShiftTeamRow;
}>;

/** 矢印のキーで、となりのセルへ動く。端では止まる */
function moveFocus(event: KeyboardEvent<HTMLElement>) {
  const cell = event.target;
  if (!(cell instanceof HTMLTableCellElement)) return;
  const row = cell.parentElement;
  const next = {
    ArrowLeft: cell.previousElementSibling,
    ArrowRight: cell.nextElementSibling,
    ArrowUp: row?.previousElementSibling?.children[cell.cellIndex],
    ArrowDown: row?.nextElementSibling?.children[cell.cellIndex],
    Home: row?.children[1],
    End: row?.lastElementChild,
  }[event.key];
  if (!(next instanceof HTMLElement) || next.tagName !== "TD") return;
  event.preventDefault();
  next.focus();
}

const ShiftRow = memo(function ShiftRow({
  row,
  activeDate,
  openedDate,
  shortNames,
  onName,
  onPress,
  onActive,
}: Readonly<{
  row: ShiftTeamRow;
  /** キーボードで止まるセルの日。この行に無い時は undefined */
  activeDate: string | undefined;
  /** 選ぶ欄を開いているセルの日 */
  openedDate: string | undefined;
  shortNames: ReadonlyMap<string, string>;
  onName: Readonly<{ current: Props["onOpen"] }>;
  onPress: CellPress;
  onActive: (employeeId: string, date: string) => void;
}>) {
  const { employee, scheduledMinutes, styleName, days } = row;
  return (
    <tr onKeyDown={moveFocus}>
      <th scope="row">
        <button
          type="button"
          className="person-link"
          aria-label={`${employee.name}のシフトを割り当てる`}
          onClick={() => onName.current(employee.id)}
        >
          {employee.name}
        </button>
        <span className="shift-team-sub">
          {hoursOf(scheduledMinutes)}
          <span className="shift-team-style">　{styleName}</span>
        </span>
      </th>
      {days.map((day) => {
        const { date, pattern, onCall, holiday, assignable, warnings } = day;
        const spoken = [
          pattern ? patternLabelOf(pattern) : assignable ? "なし" : "対象外",
          ...(onCall ? ["オンコールの待機"] : []),
          ...(warnings.length > 0 ? [`注意：${warnings.join("、")}`] : []),
          ...(day.changed ? ["保存していません"] : []),
        ].join("、");
        return (
          <td
            key={date}
            role="gridcell"
            data-off={holiday || !assignable ? "" : undefined}
            tabIndex={date === activeDate ? 0 : -1}
            aria-disabled={day.locked !== undefined ? true : undefined}
            aria-haspopup={day.locked === undefined ? "dialog" : undefined}
            aria-expanded={date === openedDate ? true : undefined}
            onFocus={() => onActive(employee.id, date)}
            onClick={(event) => onPress(row, day, event.currentTarget)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" && event.key !== " ") return;
              event.preventDefault();
              onPress(row, day, event.currentTarget);
            }}
          >
            <span className="sr-only">{spoken}</span>
            <span
              aria-hidden="true"
              className="shift-chip"
              data-band={pattern && shiftBandOf(pattern)}
              data-on-call={onCall ? "" : undefined}
              data-warning={warnings.length > 0 ? "" : undefined}
              data-changed={day.changed ? "" : undefined}
            >
              {pattern ? shortNames.get(pattern.name) : assignable ? "–" : ""}
            </span>
          </td>
        );
      })}
    </tr>
  );
});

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
