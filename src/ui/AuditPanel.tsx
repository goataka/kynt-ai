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

type Props = Readonly<{ state: AppState; user: Employee }>;

/**
 * 監査ログの検索と書き出し。要件 I-01 から I-03
 * 監査ログを直したり消したりする操作は置かない（AC-I03）
 */
export function AuditPanel({ state, user }: Props) {
  const today = toBusinessDate(state.dependencies.now());
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [actorId, setActorId] = useState("");
  const employees = state.dependencies.repositories.employees.list();
  const logs = searchAuditLogs(state.dependencies, user, {
    from,
    to,
    actorId,
  });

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
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
        <label>
          終了日
          <input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </label>
        <label>
          操作した人
          <select value={actorId} onChange={(e) => setActorId(e.target.value)}>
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
      <div className="table-scroll">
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
            {logs.map((log) => {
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
      </div>
    </section>
  );
}
