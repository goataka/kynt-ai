import { useState } from "react";
import { toBusinessDate } from "../domain/business-date";
import type { Employee } from "../domain/employee";
import {
  auditColumns,
  auditRowOf,
  searchAuditLogs,
  toAuditCsv,
} from "../usecases/audit-view";
import { downloadCsv } from "./download";
import type { AppState } from "./useAppState";
import { TableScroll } from "./TableScroll";

type Props = Readonly<{ state: AppState; user: Employee }>;

/**
 * 表に一度に出す件数。30人で3か月分（約1万件）をすべて出すと約3秒から4秒かかるため、区切って出す
 * 件数とCSVは、当てはまるすべてのログで出す（AC-I02）。docs/references/data-volume.md
 */
export const auditPageSize = 500;

/**
 * 監査ログの検索と書き出し。要件 I-01 から I-03
 * 監査ログを直したり消したりする操作は置かない（AC-I03）
 */
export function AuditPanel({ state, user }: Props) {
  const today = toBusinessDate(state.dependencies.now());
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [actorId, setActorId] = useState("");
  // 条件を変えたら、出す件数を最初の区切りに戻す
  const [shownCount, setShownCount] = useState(auditPageSize);
  const changeCondition = (set: (value: string) => void) => (value: string) => {
    set(value);
    setShownCount(auditPageSize);
  };
  const employees = state.dependencies.repositories.employees.list();
  const logs = searchAuditLogs(state.dependencies, user, {
    from,
    to,
    actorId,
  });
  const shown = logs.slice(0, shownCount);
  const rest = logs.length - shown.length;

  return (
    <section aria-labelledby="audit-heading">
      <h2 id="audit-heading">監査ログ</h2>
      <p>監査ログは追記だけで、直すことも消すこともできません。</p>
      <fieldset>
        <legend>検索の条件</legend>
        <label>
          開始日
          <input
            type="date"
            value={from}
            onChange={(e) => changeCondition(setFrom)(e.target.value)}
          />
        </label>
        <label>
          終了日
          <input
            type="date"
            value={to}
            onChange={(e) => changeCondition(setTo)(e.target.value)}
          />
        </label>
        <label>
          操作した人
          <select
            value={actorId}
            onChange={(e) => changeCondition(setActorId)(e.target.value)}
          >
            <option value="">全員</option>
            {employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.id} {e.name}
              </option>
            ))}
          </select>
        </label>
      </fieldset>
      <p>{logs.length}件</p>
      {rest > 0 && (
        <p>
          新しい順に{shown.length}
          件を表に出しています。すべてのログはCSVで書き出せます。
        </p>
      )}
      <button
        type="button"
        onClick={() =>
          downloadCsv(
            `kynt-ai-audit-${from}-${to}.csv`,
            toAuditCsv(logs, employees),
          )
        }
      >
        監査ログをCSVで書き出す
      </button>
      <TableScroll label="監査ログの検索の結果">
        <table>
          <caption>監査ログの検索の結果</caption>
          <thead>
            <tr>
              {auditColumns.map(([label]) => (
                <th key={label}>{label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((log) => {
              const row = auditRowOf(log, employees);
              return (
                <tr key={log.id}>
                  {auditColumns.map(([label, key]) => (
                    <td key={label}>{row[key]}</td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableScroll>
      {rest > 0 && (
        <button
          type="button"
          onClick={() => setShownCount((count) => count + auditPageSize)}
        >
          続きの{Math.min(rest, auditPageSize)}件を出す
        </button>
      )}
    </section>
  );
}
