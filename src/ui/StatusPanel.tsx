import { useState } from "react";
import { toBusinessDate } from "../domain/business-date";
import type { Employee } from "../domain/employee";
import type { PersonRef } from "../domain/status-summary";
import { statusSummaryOf, todayStatusOf } from "../usecases/status-summary";
import { formatMinutes } from "./format";
import type { AppState } from "./useAppState";

type Props = Readonly<{ state: AppState; user: Employee }>;

const peopleText = (people: readonly PersonRef[]) =>
  people.length === 0
    ? "なし"
    : people.map((p) => `${p.name}（${p.employeeId}）`).join("、");

const wideRoles = ["hr", "executive"] as const;

/** 状況の一覧。人事、経営者、上長が、報告を待たずに見る。要件 M-01 */
export function StatusPanel({ state, user }: Props) {
  const { dependencies } = state;
  const thisMonth = toBusinessDate(dependencies.now()).slice(
    0,
    "YYYY-MM".length,
  );
  const [month, setMonth] = useState(thisMonth);
  const summary = statusSummaryOf(dependencies, user, month);
  const wide = wideRoles.some((role) => user.roles.includes(role));
  const who = wide ? "全員" : "あなたが承認する人";
  const today = toBusinessDate(dependencies.now());
  const todayGroups = todayStatusOf(dependencies, user);

  return (
    <section aria-labelledby="status-heading">
      <h2 id="status-heading">状況の一覧</h2>
      <div className="table-scroll">
        <table>
          <caption>
            今日（{today}）の、{who}の出勤の状況
          </caption>
          <thead>
            <tr>
              <th>状況</th>
              <th>人数</th>
              <th>人</th>
            </tr>
          </thead>
          <tbody>
            {todayGroups.map((group) => (
              <tr key={group.state}>
                <td>{group.label}</td>
                <td>{group.people.length}人</td>
                <td>{peopleText(group.people)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint">
        今日の打刻と、承認された休暇で分けます。開いた時の状況なので、タブを開き直すと新しくなります。休日とシフトの割り当てが無い日の人は、未出勤に入れず休日に出します。
      </p>
      <label>
        月
        <input
          type="month"
          value={month}
          onChange={(event) => setMonth(event.target.value)}
        />
      </label>
      <div className="table-scroll">
        <table>
          <caption>
            {month}の、{who}の気をつけること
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
                  {item.kind === "pendingRequests" ? "件" : "人"}
                </td>
                <td>{peopleText(item.people)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint">
        承認待ちの申請と年5日の不足は、今の状況です。ほかは選んだ月の分です。くわしくは、承認、勤務表、休暇、36協定のタブで確かめます。
      </p>
      <div className="table-scroll">
        <table>
          <caption>{month}の締めの段階</caption>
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
                <td>{peopleText(stage.people)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="table-scroll">
        <table>
          <caption>{month}の所属ごとの時間</caption>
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
      </div>
    </section>
  );
}
