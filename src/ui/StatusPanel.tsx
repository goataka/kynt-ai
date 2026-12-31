import { useState } from "react";
import { toBusinessDate } from "../domain/business-date";
import type { Employee } from "../domain/employee";
import { isCountedByCase, type PersonRef } from "../domain/status-summary";
import { statusSummaryOf } from "../usecases/status-summary";
import { formatMinutes } from "./format";
import type { AppState } from "./useAppState";
import { TableScroll } from "./TableScroll";
import { MonthPicker } from "./MonthPicker";
import { LongHint } from "./LongHint";
import { PersonTimesheet } from "./PersonTimesheet";
import { SubTabs } from "./SubTabs";
import { TodayStatus } from "./TodayStatus";

type Props = Readonly<{
  state: AppState;
  user: Employee;
}>;

// 当てはまる人は、読点でつながった文にせず1人1行にし、多い時は初めの数人だけを出す（PURE の P-13、AC-M08）
const shownPeople = 5;
const personText = (p: PersonRef) => `${p.name}（${p.employeeId}）`;

function PeopleList({
  people,
  all,
  month,
}: Readonly<{ people: readonly PersonRef[]; all: boolean; month: string }>) {
  if (people.length === 0) return <>なし</>;
  const shown = all ? people : people.slice(0, shownPeople);
  const rest = people.length - shown.length;
  return (
    <ul className="people-list">
      {shown.map((p, i) => (
        <li key={`${p.employeeId}-${i}`}>
          <PersonTimesheet employeeId={p.employeeId} month={month}>
            {personText(p)}
          </PersonTimesheet>
        </li>
      ))}
      {rest > 0 && <li className="hint">ほか{rest}人</li>}
    </ul>
  );
}

// 残りの人を開く操作は、表の外の下に置く。狭い幅で、留めた左の列にセルの中の操作が隠れて押せなくなるため（AC-M08）
function AllPeopleToggle({
  name,
  groups,
  all,
  onChange,
}: Readonly<{
  name: string;
  groups: readonly (readonly PersonRef[])[];
  all: boolean;
  onChange: (all: boolean) => void;
}>) {
  if (!groups.some((people) => people.length > shownPeople)) return null;
  return (
    <button
      type="button"
      aria-label={`${name}の、${all ? `人を${shownPeople}人までにする` : "すべての人を出す"}`}
      onClick={() => onChange(!all)}
    >
      {all ? `人を${shownPeople}人までにする` : "すべての人を出す"}
    </button>
  );
}

const wideRoles = ["hr", "executive"] as const;

const views = {
  today: "今日",
  items: "気をつけること",
  stages: "締め",
  hours: "所属ごと",
} as const;
type View = keyof typeof views;

/** 状況の一覧。人事、経営者、上長が、報告を待たずに見る。要件 M-01 */
export function StatusPanel({ state, user }: Props) {
  const [view, setView] = useState<View>("today");
  const [month, setMonth] = useState(
    toBusinessDate(state.dependencies.now()).slice(0, "YYYY-MM".length),
  );
  const wide = wideRoles.some((role) => user.roles.includes(role));
  const who = wide ? "全員" : "あなたが承認する人";

  return (
    <section aria-labelledby="status-heading">
      <h2 id="status-heading">状況の一覧</h2>
      <SubTabs
        label="状況の切り替え"
        tabs={views}
        value={view}
        onChange={setView}
      />
      {view === "today" ? (
        <TodayStatus state={state} user={user} who={who} />
      ) : (
        <MonthStatus
          state={state}
          user={user}
          view={view}
          month={month}
          onMonth={setMonth}
        />
      )}
    </section>
  );
}

/** 選んだ月の、気をつけること、締めの段階、所属ごとの時間。どれも同じ集計から出す */
function MonthStatus({
  state,
  user,
  view,
  month,
  onMonth,
}: Props &
  Readonly<{
    view: Exclude<View, "today">;
    month: string;
    onMonth: (month: string) => void;
  }>) {
  const [allItems, setAllItems] = useState(false);
  const [allStages, setAllStages] = useState(false);
  const summary = statusSummaryOf(state.dependencies, user, month);
  const wide = wideRoles.some((role) => user.roles.includes(role));
  const who = wide ? "全員" : "あなたが承認する人";
  // 見る人の役割で、数える範囲が変わる。範囲と人数を表の見出しに出す。不具合 D-009
  const headcount = summary.stages.reduce((n, s) => n + s.people.length, 0);
  const scope = `${who}（${headcount}人）`;

  return (
    <>
      <MonthPicker label="月" value={month} onChange={onMonth} />
      {view === "items" && (
        <>
          <TableScroll label={`${month}の、${scope}の気をつけること`}>
            <table>
              <caption>
                {month}の、{scope}の気をつけること
              </caption>
              <thead>
                <tr>
                  <th>項目</th>
                  <th>件数</th>
                  <th>当てはまる人</th>
                </tr>
              </thead>
              <tbody>
                {summary.items.map((item) => (
                  <tr key={item.kind}>
                    <td>{item.label}</td>
                    <td>
                      {item.count}
                      {isCountedByCase(item.kind) ? "件" : "人"}
                    </td>
                    <td>
                      <PeopleList
                        people={item.people}
                        all={allItems}
                        month={month}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
          <AllPeopleToggle
            name="気をつけること"
            groups={summary.items.map((i) => i.people)}
            all={allItems}
            onChange={setAllItems}
          />
          <LongHint summary="承認待ちの申請と月の確定、年5日の不足は、今の状況です。ほかは選んだ月の分です。">
            くわしくは、承認、勤務表、休暇、36協定のタブで確かめます。
            {wide &&
              "この一覧は全員の分を数えます。承認のタブの件数は、あなたが承認できるものだけです。"}
          </LongHint>
        </>
      )}
      {view === "stages" && (
        <>
          <TableScroll label={`${month}の、${scope}の締めの段階`}>
            <table>
              <caption>
                {month}の、{scope}の締めの段階
              </caption>
              <thead>
                <tr>
                  <th>段階</th>
                  <th>人数</th>
                  <th>人</th>
                </tr>
              </thead>
              <tbody>
                {summary.stages.map((stage) => (
                  <tr key={stage.stage}>
                    <td>{stage.label}</td>
                    <td>{stage.people.length}人</td>
                    <td>
                      <PeopleList
                        people={stage.people}
                        all={allStages}
                        month={month}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
          <AllPeopleToggle
            name="締めの段階"
            groups={summary.stages.map((s) => s.people)}
            all={allStages}
            onChange={setAllStages}
          />
        </>
      )}
      {view === "hours" && (
        <>
          <TableScroll label={`${month}の、${scope}の所属ごとの時間`}>
            <table>
              <caption>
                {month}の、{scope}の所属ごとの時間
              </caption>
              <thead>
                <tr>
                  <th>所属</th>
                  <th>人数</th>
                  <th>実労働の合計</th>
                  <th>法定外の合計</th>
                  <th>1人あたりの実労働</th>
                  <th>1人あたりの法定外</th>
                </tr>
              </thead>
              <tbody>
                {summary.departments.length === 0 ? (
                  <tr>
                    <td colSpan={6}>対象の人がいません</td>
                  </tr>
                ) : (
                  summary.departments.map((d) => (
                    <tr key={d.department}>
                      <td>{d.department}</td>
                      <td>{d.people}人</td>
                      <td>{formatMinutes(d.workingMinutes)}</td>
                      <td>{formatMinutes(d.legalOvertimeMinutes)}</td>
                      <td>{formatMinutes(d.averageWorkingMinutes)}</td>
                      <td>{formatMinutes(d.averageLegalOvertimeMinutes)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </TableScroll>
          {summary.places.length > 0 && (
            <TableScroll label={`${month}の、${scope}の勤務先ごとの時間`}>
              <table>
                <caption>
                  {month}の、{scope}の勤務先ごとの時間
                </caption>
                <thead>
                  <tr>
                    <th>勤務先</th>
                    <th>働いた人数</th>
                    <th>出勤日数</th>
                    <th>実労働の合計</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.places.map((p) => (
                    <tr key={p.place}>
                      <td>{p.place}</td>
                      <td>{p.people}人</td>
                      <td>{p.days}日</td>
                      <td>{formatMinutes(p.actualMinutes)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          )}
          {summary.places.length > 0 && (
            <p className="hint">
              勤務先は、その日の出勤の打刻に入れた場所の名前です。1人が何か所かで働いた月は、それぞれの勤務先に数えます。訪問先は数えません。
            </p>
          )}
        </>
      )}
    </>
  );
}
