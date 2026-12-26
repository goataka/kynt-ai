import { useState } from "react";
import { dateInputMax } from "./date-input";
import { correctionRankingOf } from "../usecases/correction-ranking";
import { currentMonthOf } from "../usecases/monthly-close";
import {
  auditChainProblemLabels,
  type AuditChainReport,
} from "../domain/audit-chain";
import { auditActionLabelOf } from "../domain/audit-log";
import { toBusinessDate, toBusinessTime } from "../domain/business-date";
import type { Employee } from "../domain/employee";
import {
  auditColumns,
  auditRowOf,
  searchAuditLogs,
  toAuditCsv,
  verifyAuditLogs,
} from "../usecases/audit-view";
import { downloadCsv } from "./download";
import type { AppState } from "./useAppState";
import { TableScroll } from "./TableScroll";
import { MonthPicker } from "./MonthPicker";
import { PersonTimesheet } from "./PersonTimesheet";

type Props = Readonly<{
  state: AppState;
  user: Employee;
  onError: (message: string | undefined) => void;
  /** 名前から開いた勤務表から戻った時の月。AC-K91 */
  initialMonth?: string | undefined;
}>;

/**
 * 表に一度に出す件数。30人で3か月分（約1万件）をすべて出すと約3秒から4秒かかるため、区切って出す
 * 件数とCSVは、当てはまるすべてのログで出す（AC-I02）。docs/references/data-volume.md
 */
export const auditPageSize = 500;

/**
 * 監査ログの検索と書き出し。要件 I-01 から I-03
 * 監査ログを直したり消したりする操作は置かない（AC-I03）
 */
export function AuditPanel({ state, user, onError, initialMonth }: Props) {
  const today = toBusinessDate(state.dependencies.now());
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [actorId, setActorId] = useState("");
  const [ruleChangesOnly, setRuleChangesOnly] = useState(false);
  const [report, setReport] = useState<AuditChainReport>();
  // 条件を変えたら、出す件数を最初の区切りに戻す
  const [shownCount, setShownCount] = useState(auditPageSize);
  const changeCondition = (set: (value: string) => void) => (value: string) => {
    set(value);
    setShownCount(auditPageSize);
  };
  const employees = state.dependencies.repositories.employees.list();
  const requests = state.dependencies.repositories.requests.list();
  const logs = searchAuditLogs(state.dependencies, user, {
    from,
    to,
    actorId,
    ruleChangesOnly,
  });
  const shown = logs.slice(0, shownCount);
  const rest = logs.length - shown.length;

  return (
    <section aria-labelledby="audit-heading">
      <h2 id="audit-heading">監査ログ</h2>
      <p>
        監査ログは追記だけで、直すことも消すこともできません。データの読み込みや試しのデータへの置き換えでも消えず、前の記録も残ります。
      </p>
      <fieldset>
        <legend>検索の条件</legend>
        <label>
          開始日
          <input
            type="date"
            max={dateInputMax}
            value={from}
            onChange={(e) => changeCondition(setFrom)(e.target.value)}
          />
        </label>
        <label>
          終了日
          <input
            type="date"
            max={dateInputMax}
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
        <label>
          <input
            type="checkbox"
            checked={ruleChangesOnly}
            onChange={(e) => {
              setRuleChangesOnly(e.target.checked);
              setShownCount(auditPageSize);
            }}
          />
          会社のルールの変更だけ（36協定、締め日、給与向けのCSVの書き出しの決まり、勤務間インターバル、休日、休暇の種類、勤務形態）
        </label>
      </fieldset>
      <ChainCheck
        report={report}
        onVerify={() =>
          onError(
            state.run(() =>
              setReport(verifyAuditLogs(state.dependencies, user)),
            ),
          )
        }
      />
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
            toAuditCsv(logs, employees, requests),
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
              const row = auditRowOf(log, employees, requests);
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
      <CorrectionRanking state={state} initialMonth={initialMonth} />
    </section>
  );
}

/**
 * 打刻の修正が多い人と、打刻と申告やパソコンの記録の違いが大きい人。調べる人の当たりを付ける
 * 要件 I-05、受け入れ基準 AC-I08、対応表の L-32
 */
function CorrectionRanking({
  state,
  initialMonth,
}: Readonly<{ state: AppState; initialMonth?: string | undefined }>) {
  const [month, setMonth] = useState(
    () => initialMonth ?? currentMonthOf(state.dependencies),
  );
  const rows = correctionRankingOf(state.dependencies, month);
  const caption = `${month}分の、修正と違いの多い人`;
  return (
    <>
      <h3>修正と違いの多い人</h3>
      <p className="hint">
        その月の分に、承認された打刻修正の件数、残業や休日出勤の申請と打刻が30分以上違う日（申請なしを含む）、パソコンの記録と打刻が30分以上違う日を、人ごとに数えます。多い人から並べます。多いことは不正を意味しません。本人と上長に実態を確かめる手がかりにします。
      </p>
      <MonthPicker label="対象月" value={month} onChange={setMonth} />
      {rows.length === 0 ? (
        <p>{month}分に、修正や違いのある人はいません。</p>
      ) : (
        <TableScroll label={caption}>
          <table>
            <caption>{caption}</caption>
            <thead>
              <tr>
                <th>番号</th>
                <th>氏名</th>
                <th>打刻修正（件）</th>
                <th>申請との違い（日）</th>
                <th>パソコンとの差（日）</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.employee.id}>
                  <td>{row.employee.id}</td>
                  <td>
                    <PersonTimesheet employeeId={row.employee.id} month={month}>
                      {row.employee.name}
                    </PersonTimesheet>
                  </td>
                  <td>{row.corrections}</td>
                  <td>{row.discrepancyDays}</td>
                  <td>{row.pcGapDays}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
    </>
  );
}

/** 見つかった跡は、多くても先頭から出す件数 */
const shownProblems = 20;

type ChainCheckProps = Readonly<{
  report: AuditChainReport | undefined;
  onVerify: () => void;
}>;

/** 監査ログの書き換えと削除の跡を確かめる。要件 I-06、受け入れ基準 AC-I06 */
function ChainCheck({ report, onVerify }: ChainCheckProps) {
  return (
    <fieldset>
      <legend>書き換えの確かめ</legend>
      <p className="hint" id="audit-chain-hint">
        記録ごとに、中身と1つ前の記録から作った印（SHA-256）を付けています。中身を書き換えたり、途中の記録を消したりすると、印が合わなくなります。最後の記録の印を控えておくと、後で最後の記録を消された時にも気づけます。この実証版はブラウザに保存するため、印ごと作り直されると気づけません。
      </p>
      <button
        type="button"
        aria-describedby="audit-chain-hint"
        onClick={onVerify}
      >
        監査ログの書き換えを確かめる
      </button>
      <div role="status">{report && <ChainResult report={report} />}</div>
    </fieldset>
  );
}

function ChainResult({ report }: Readonly<{ report: AuditChainReport }>) {
  const { totalCount, legacyCount, problems, lastHash } = report;
  return (
    <>
      {problems.length === 0 ? (
        <p>{`${totalCount}件を確かめました。書き換えと削除の跡はありません。`}</p>
      ) : (
        <p className="warning">
          {`${totalCount}件のうち${problems.length}件に、書き換えか削除の跡があります。`}
        </p>
      )}
      {legacyCount > 0 && (
        <p>{`印を入れる前の記録が${legacyCount}件あり、その記録は確かめられません。`}</p>
      )}
      {problems.length > 0 && (
        <ul aria-label="書き換えか削除の跡がある記録">
          {problems.slice(0, shownProblems).map(({ position, log, kind }) => (
            <li key={position}>
              {`${position}件目（${toBusinessDate(log.occurredAt)} ${toBusinessTime(log.occurredAt)}、${auditActionLabelOf(log.action)}）：${auditChainProblemLabels[kind]}`}
            </li>
          ))}
        </ul>
      )}
      {problems.length > shownProblems && (
        <p>{`ほかに${problems.length - shownProblems}件あります。`}</p>
      )}
      {lastHash !== "" && (
        <p>
          最後の記録の印：<code>{lastHash}</code>
        </p>
      )}
    </>
  );
}
