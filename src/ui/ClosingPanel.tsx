import { Fragment, useState, type FormEvent } from "react";
import { importPcLogs, pcLogCsvHeader } from "../usecases/pc-log";
import { closingPeriodOf, latestClosingDay } from "../domain/closing";
import type { Employee } from "../domain/employee";
import {
  canExportPayroll,
  canManageClosing,
  defaultPayrollLayout,
  exportPayrollCsv,
  maxPayrollLabelLength,
  payrollColumnNotes,
  payrollColumns,
  payrollMonthStateOf,
  payrollRowsOf,
  payrollTotalOf,
  type PayrollRow,
  mainPayrollColumns,
  PayrollTimeFormat,
  payrollTimeFormatLabels,
  payrollValueOf,
  unconfirmedExportUnrecordedMessage,
} from "../usecases/payroll";
import {
  CloseAction,
  closeStageLabels,
  CloseStage,
} from "../domain/monthly-close";
import {
  changeCloseStage,
  attentionDaysToPass,
  closeWarningsOf,
  closeStageOf,
  currentMonthOf,
  previousMonthLeftOf,
} from "../usecases/monthly-close";
import { CloseWarningConfirm } from "./CloseWarningConfirm";
import { useFieldErrors } from "./field-error";
import { ConfirmBox } from "./ConfirmBox";
import {
  saveClosedPayrollExportOnly,
  saveClosingDay,
  savePayrollLayout,
} from "../usecases/settings";
import { downloadCsv } from "./download";
import type { AppState } from "./useAppState";
import { StatusMessage, useStatusMessage } from "./StatusMessage";
import { TableScroll } from "./TableScroll";
import { ChangeNoteFields } from "./ChangeNoteFields";
import type { ChangeNote } from "../domain/rule-change";
import { PremiumWageSection } from "./PremiumWageSection";
import { MonthPicker } from "./MonthPicker";
import { PreviousMonthNote } from "./PreviousMonthNote";
import { PersonTimesheet } from "./PersonTimesheet";
import { LongHint } from "./LongHint";
import { SubTabs } from "./SubTabs";
import { isSettingUp } from "./SetupSteps";

type Props = Readonly<{
  state: AppState;
  user: Employee;
  onError: (message: string | undefined) => void;
}>;

/** 月の締めと給与向けの出力を見られる人。要件 G-01 から G-04 */
export const canSeeClosing = canExportPayroll;

type FormProps = Props &
  Readonly<{ onDone: (message: string | undefined) => void }>;

const monthEnd = "end";

/**
 * 開いている確かめの欄。いつも画面に1つだけにする（不具合 D-091、AC-G27）
 * 2つ開くと、片方を閉じて下が動いた時に、続けて押した所へ、もう片方の「確定する」が来ることがある
 */
type Confirm =
  | Readonly<{ kind: "export" }>
  | Readonly<{ kind: "bulk" }>
  | Readonly<{
      kind: "one";
      employeeId: string;
      warnings: readonly string[];
    }>
  | Readonly<{ kind: "reopen"; employeeId: string }>;

/** 画面の中の切り替え。毎月の締めの表を先に見せ、年に数回しか変えない設定を分ける（AC-G24） */
const viewLabels = {
  closing: "締めの状況",
  premium: "割増の分",
  settings: "取り込みと設定",
} as const;
type View = keyof typeof viewLabels;

/** 段階の絞りに添える、だれを待っているか。月の締めの流れも、この並びで分かる（AC-G10） */
const stageWaits: Readonly<Record<CloseStage, string>> = {
  open: "本人の確定を待つ",
  confirmed: "上長の承認を待つ",
  approved: "人事が締める",
  // 書き出せるかは、書き出しの決まりと、使い始めた月で変わる。ここでは、その人の段階だけを言う
  closed: "締めが済んだ",
};

/** 設定の見出しに添える、今の締め日と書き出しの決まり（AC-G24） */
function closingSettingsSummary(state: AppState) {
  const settings = state.dependencies.repositories.settings.get();
  const day =
    settings.closingDay === undefined ? "月末" : `${settings.closingDay}日`;
  const rule =
    settings.closedPayrollExportOnly === true
      ? "全員を締めた月だけ"
      : "締めていない月も未確定で書き出せる";
  return `今の設定：締め日は${day}、給与向けのCSVは${rule}`;
}

/** 表の見出しで、時間がどの形かを短く言う */
const timeUnitLabels: Readonly<Record<PayrollTimeFormat, string>> = {
  minutes: "分",
  decimalHours: "時間の小数",
  hoursMinutes: "時:分",
};

/** 数の列は右にそろえ、桁を縦に見比べられるようにする */
const numberClass = (rows: readonly PayrollRow[], key: keyof PayrollRow) =>
  rows.length > 0 && typeof rows[0]?.[key] === "number" ? "num" : undefined;

export function ClosingPanel({ state, user, onError }: Props) {
  const [month, setMonth] = useState(() => currentMonthOf(state.dependencies));
  // はじめの登録の「締め日」から来た時は、締める人がまだいないので、設定から見せる（AC-K97）
  const [view, setView] = useState<View>(() =>
    isSettingUp(state, user) ? "settings" : "closing",
  );
  /** 表に出す締めの段階。選ばない時はすべて */
  const [stage, setStage] = useState<CloseStage>();
  const [confirm, setConfirm] = useState<Confirm>();
  /** 済んだ時、やめた時、月や決まりを変えた時に畳む。前の月の知らせを見たまま、変えた後の月を進めない */
  const fold = () => setConfirm(undefined);
  const changeMonth = (to: string) => {
    fold();
    setMonth(to);
  };
  // 締め日、締め、書き出しが済んだことを、読み上げにも知らせる。欄は画面に1つにする。AC-K31
  const [status, setStatus] = useStatusMessage();
  const done = (message: string | undefined) => {
    fold();
    setStatus(message);
  };
  const { closingDay, closedPayrollExportOnly } =
    state.dependencies.repositories.settings.get();
  const period = closingPeriodOf(month, closingDay);
  const rows = payrollRowsOf(state.dependencies, user, month);
  // 給与の担当は書き出しだけを行い、締めは変えない（職務を分ける）。要件 K-32
  const canManage = canManageClosing(user);
  const monthState = payrollMonthStateOf(state.dependencies, month, rows);
  // 月が変わった後も、先月の締めが残っていれば知らせる。AC-K93
  const previous = previousMonthLeftOf(
    state.dependencies,
    state.dependencies.repositories.employees.list(),
    [CloseStage.open, CloseStage.confirmed, CloseStage.approved],
  );
  // 要確認の日を残したまま締める理由。別の人や別の月の締めには残さない
  const [reopenReason, setReopenReason] = useState("");
  const { record, fieldProps } = useFieldErrors();
  const reasonErrorPropsOf = (employeeId: string) => (hint?: string) =>
    fieldProps("reason", { scope: employeeId, ...(hint && { hint }) });
  const [closeReason, setCloseReason] = useState({ of: "", text: "" });
  const closeOne = (
    employeeId: string,
    warningsAccepted: boolean,
    reason: string,
  ) => {
    const message = state.run(
      () =>
        changeCloseStage(state.dependencies, user, {
          action: CloseAction.close,
          employeeId,
          month,
          reason,
          warningsAccepted,
        }),
      record(employeeId),
    );
    onError(message);
    if (message === undefined) {
      setCloseReason({ of: "", text: "" });
      done(`${employeeId}の${month}分を締めました。`);
    }
  };
  const reopenOne = (employeeId: string) => {
    const message = state.run(
      () =>
        changeCloseStage(state.dependencies, user, {
          action: CloseAction.reopen,
          employeeId,
          month,
          reason: reopenReason,
          warningsAccepted: false,
        }),
      record(employeeId),
    );
    onError(message);
    if (message === undefined) {
      setReopenReason("");
      done(`${employeeId}の${month}分の締めを解除しました。`);
    }
  };
  const askClose = (employeeId: string) => {
    const of = `${employeeId} ${month}`;
    if (closeReason.of !== of) setCloseReason({ of, text: "" });
    // 期間の途中や要確認の日がある月は、締める前に知らせる。AC-G12
    const warnings = closeWarningsOf(
      state.dependencies,
      employeeId,
      month,
      CloseAction.close,
    );
    // 知らせの無い人も、1回押しただけでは締めない。締めた後に表が動き、続けて押すと別の人の「締める」に当たる（D-091、AC-G27）
    setConfirm({ kind: "one", employeeId, warnings });
  };
  const stageOf = new Map(
    rows.map(({ employeeId }) => [
      employeeId,
      closeStageOf(state.dependencies, employeeId, month),
    ]),
  );
  const stageIn = ({ employeeId }: { employeeId: string }) =>
    stageOf.get(employeeId) ?? CloseStage.open;
  const shownRows =
    stage === undefined
      ? rows
      : rows.filter(({ employeeId }) => stageOf.get(employeeId) === stage);
  // 上長が承認した人のうち、締める前の知らせの無い人。まとめて締められる（PURE の P-11、AC-G22）
  const approvedIds = rows
    .map(({ employeeId }) => employeeId)
    .filter((id) => stageOf.get(id) === CloseStage.approved);
  const quietIds = approvedIds.filter(
    (id) =>
      closeWarningsOf(state.dependencies, id, month, CloseAction.close)
        .length === 0,
  );
  // 記録なしの日が残る人。記録なしは欠勤に数えないので、本当に休んだ日を欠勤と決めずに締めると、控除しないまま払う。
  // 記録なしは締める前の知らせになるので、まとめての締めからは外れる（新-77、AC-A18）
  const noRecordCount = approvedIds.filter(
    (id) => (rows.find((row) => row.employeeId === id)?.noRecordDays ?? 0) > 0,
  ).length;
  const closeQuiet = () => {
    const failed: string[] = [];
    quietIds.forEach((id) => {
      const message = state.run(() =>
        changeCloseStage(state.dependencies, user, {
          action: CloseAction.close,
          employeeId: id,
          month,
          reason: "",
          warningsAccepted: false,
        }),
      );
      if (message !== undefined) failed.push(`${id}（${message}）`);
    });
    done(
      `${quietIds.length - failed.length}人の${month}分を締めました。${failed.length > 0 ? `締められなかった人：${failed.join("、")}` : ""}`,
    );
  };
  // 給与ソフトが取り込める時間の形。画面の表も同じ形で見せる。AC-G11
  const [timeFormat, setTimeFormat] = useState<PayrollTimeFormat>(
    PayrollTimeFormat.minutes,
  );
  /** 26列を全部出すか。選んだことは、この画面を開いている間だけ覚える（AC-G32） */
  const [allColumns, setAllColumns] = useState(false);
  const columns = payrollColumns
    .slice(2)
    .filter(([, key]) => allColumns || mainPayrollColumns.includes(key));
  const exportCsv = (unconfirmedAccepted: boolean) => {
    fold();
    let recorded = true;
    const failure = state.run(() => {
      // 未確定のまま書き出したことは監査ログに残す。AC-G08
      const file = exportPayrollCsv(state.dependencies, user, month, {
        unconfirmedAccepted,
        timeFormat,
      });
      recorded = file.recorded;
      downloadCsv(file.fileName, file.content);
    });
    // 保存の容量がいっぱいでも書き出しは通し、記録を残せなかったことを出す。AC-K14
    onError(
      failure ?? (recorded ? undefined : unconfirmedExportUnrecordedMessage),
    );
    setStatus(
      failure === undefined ? "給与向けのCSVを書き出しました。" : undefined,
    );
  };

  const premiumWage = (
    <PremiumWageSection
      state={state}
      user={user}
      month={month}
      onError={onError}
    />
  );

  /** 知らせの無い人がいる時は、まとめての締めを主のボタンにする。いない時は、CSVの書き出しが主 */
  const bulk = canManage && quietIds.length > 0;
  const premiumView = monthState.beforeStart ? (
    // 使い始める前の月は打刻が無く、「賃金が未登録」の行が直すことに見えるので、たたむ。
    // 人ごとの表は、前の月を締める時と5分で試す手順で使うので、たたまない。AC-K96
    <details className="agreement-view">
      <summary>割増賃金の分を開く（打刻の記録が無いため0）</summary>
      {premiumWage}
    </details>
  ) : (
    premiumWage
  );
  return (
    <section aria-labelledby="closing-heading">
      <div className="month-bar">
        <h2 id="closing-heading">締めと出力</h2>
        <MonthPicker label="対象月" value={month} onChange={changeMonth} />
        <p className="hint">
          集計期間：{period.first}から{period.last}
        </p>
      </div>
      <div className="sub-tabs-row">
        <SubTabs
          label="締めと出力の中の切り替え"
          tabs={viewLabels}
          value={view}
          onChange={(to) => {
            fold();
            setView(to);
          }}
        />
        <div className="buttons head-actions">
          <button
            type="button"
            className={bulk ? "secondary" : "primary"}
            onClick={() => {
              // 締めていない人がいる月は、すぐには書き出さず、未確定であることを確かめてもらう。AC-G08
              // 全員を締めた月だけ書き出す決まりの時は、確かめずに理由を出す。AC-G14
              if (
                !closedPayrollExportOnly &&
                !monthState.beforeStart &&
                monthState.openEmployeeIds.length > 0
              ) {
                onError(undefined);
                setStatus(undefined);
                setConfirm({ kind: "export" });
                return;
              }
              exportCsv(false);
            }}
          >
            給与向けのCSVを書き出す
          </button>
          {bulk && (
            <button
              type="button"
              className="primary"
              onClick={() => setConfirm({ kind: "bulk" })}
            >
              {`知らせの無い${quietIds.length}人をまとめて締める`}
            </button>
          )}
        </div>
      </div>
      {confirm?.kind === "export" && monthState.openEmployeeIds.length > 0 && (
        <div role="alert">
          <p>
            {month}分は、まだ締めていない人が
            {monthState.openEmployeeIds.length}人います（
            {monthState.openEmployeeIds.join("、")}
            ）。その人の数は未確定で、締めるまでに変わることがあります。給与の計算に使う時は、全員を締めてから書き出し直してください。
          </p>
          <div className="buttons">
            <button type="button" onClick={() => exportCsv(true)}>
              未確定のまま書き出す
            </button>
            <button type="button" onClick={fold}>
              書き出さない
            </button>
          </div>
        </div>
      )}
      {confirm?.kind === "bulk" && (
        <div className="bulk-close" role="group" aria-label="まとめて締める">
          <ConfirmBox
            confirmLabel="まとめての締めを確定"
            onConfirm={closeQuiet}
            onCancel={fold}
          >
            <p>
              {`${quietIds.join("、")}の${month}分を締めます。締めた月は、解除するまで変えられません。`}
            </p>
          </ConfirmBox>
        </div>
      )}
      <StatusMessage shown={status} />
      {view === "premium" && premiumView}
      {view === "settings" && (
        <>
          <h3>締め日と書き出しの設定</h3>
          <p>{closingSettingsSummary(state)}</p>
          {canManage && (
            <>
              <ClosingDayForm
                state={state}
                user={user}
                onError={onError}
                onDone={done}
              />
              <PayrollExportRuleForm
                state={state}
                user={user}
                onError={onError}
                onDone={done}
              />
            </>
          )}
          <PayrollLayoutForm
            state={state}
            user={user}
            onError={onError}
            onDone={done}
          />
          {canManage && (
            <PcLogImport
              state={state}
              user={user}
              onError={onError}
              onDone={done}
            />
          )}
        </>
      )}
      {view === "closing" && (
        <>
          {!canManage && (
            <p className="hint">
              給与の担当は、締めの状態を見て給与向けのCSVを書き出せます。締めと解除、締め日や書き出しの決まりは、人事・労務が行います。
            </p>
          )}
          {month === currentMonthOf(state.dependencies) &&
            previous.employeeIds.length > 0 && (
              <PreviousMonthNote
                month={previous.month}
                text={`は、締めていない人が${previous.employeeIds.length}人います。`}
                onOpen={changeMonth}
              />
            )}
          {monthState.beforeStart && (
            <p role="note">
              {month}分は、このシステムを使い始めた日（{monthState.startedOn}
              ）より前の月です。打刻の記録が無いため集計は0で、給与向けのCSVは出せません。前の仕組みの集計を使ってください。
            </p>
          )}
          {monthState.partlyBeforeStart && (
            <p role="note">
              集計期間のうち、このシステムを使い始めた日（{monthState.startedOn}
              ）より前の日は、打刻の記録が無いため集計に入っていません。
            </p>
          )}
          {!monthState.beforeStart && monthState.openEmployeeIds.length > 0 && (
            <p role="note">
              締めていない人が{monthState.openEmployeeIds.length}
              人います。その人の数は未確定で、締めるまでに変わることがあります。
              {closedPayrollExportOnly
                ? "この会社は全員を締めた月だけ書き出す決まりなので、全員を締めるまで給与向けのCSVは書き出せません。"
                : "書き出すCSVのファイル名には「未確定」が付きます。"}
            </p>
          )}
          <div
            className="stage-filter"
            role="group"
            aria-label="締めの段階で絞る"
          >
            {[undefined, ...Object.values(CloseStage)].map((to) => {
              const count =
                to === undefined
                  ? rows.length
                  : [...stageOf.values()].filter((of) => of === to).length;
              return (
                <button
                  key={to ?? "all"}
                  type="button"
                  aria-pressed={to === stage}
                  onClick={() => {
                    fold();
                    setStage(to);
                  }}
                >
                  <span className="stage-name">
                    {to === undefined ? "すべて" : closeStageLabels[to]}
                  </span>
                  <span className="stage-count">
                    {count}
                    <span className="stage-unit">人</span>
                  </span>
                  <span className="stage-wait">
                    {to === undefined ? "この月の対象の人" : stageWaits[to]}
                  </span>
                </button>
              );
            })}
          </div>
          {canManage && approvedIds.length > quietIds.length && (
            <p className="hint">
              {`上長が承認した${approvedIds.length}人のうち、知らせのある${approvedIds.length - quietIds.length}人は、表で1人ずつ確かめて締めます。${noRecordCount > 0 ? `うち記録なしの日が残る人が${noRecordCount}人います。記録なしの日は欠勤に数えないので、休んだ日は勤務表で欠勤と決め、打刻を忘れた日は打刻修正で直してから締めます。` : ""}`}
            </p>
          )}
          <div className="table-tools">
            <label>
              時間の形
              <select
                value={timeFormat}
                onChange={(event) =>
                  setTimeFormat(event.target.value as PayrollTimeFormat)
                }
              >
                {Object.values(PayrollTimeFormat).map((format) => (
                  <option key={format} value={format}>
                    {payrollTimeFormatLabels[format]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              列
              <select
                value={allColumns ? "all" : "main"}
                onChange={(event) =>
                  setAllColumns(event.target.value === "all")
                }
              >
                <option value="main">主な列</option>
                <option value="all">すべての列（CSVと同じ）</option>
              </select>
            </label>
          </div>
          {timeFormat === PayrollTimeFormat.decimalHours && (
            <p role="note">
              時間の小数は小数第2位までで、端数は切り上げます。正確な値が要る時は、分の整数か時:分を選んでください。
            </p>
          )}
          <TableScroll
            label={`${month}分の給与向けの集計（時間は${timeUnitLabels[timeFormat]}）`}
          >
            <table className="closing-table">
              <caption>
                {month}分の給与向けの集計（時間は{timeUnitLabels[timeFormat]}）
              </caption>
              <thead>
                <tr>
                  {payrollColumns.slice(0, 2).map(([label]) => (
                    <th key={label}>{label}</th>
                  ))}
                  {/* 締めの欄を名前の隣に置き、横にスクロールしなくても締められるようにする（PURE の P-11、AC-G22） */}
                  <th>締めの状態</th>
                  <th>締め</th>
                  {columns.map(([label, key]) => (
                    <th key={label} className={numberClass(shownRows, key)}>
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {/* 給与へ渡す前の突き合わせに使うので、表のいちばん下ではなく、見出しのすぐ下に出す（AC-G32） */}
                {shownRows.length > 0 && (
                  <tr className="total-row">
                    {/* 左に留まるのは1列目だけ。人数まで1列目に入れると、横に動かした時に合計の数を隠す */}
                    <th scope="row">合計</th>
                    <td>{shownRows.length}人</td>
                    <td colSpan={2} />
                    {columns.map(([label, key]) => (
                      <td key={label} className={numberClass(shownRows, key)}>
                        {payrollTotalOf(shownRows, key, timeFormat)}
                      </td>
                    ))}
                  </tr>
                )}
                {shownRows.map((row) => (
                  <Fragment key={row.employeeId}>
                    <tr>
                      {payrollColumns.slice(0, 2).map(([label, key]) => (
                        <td key={label}>
                          {key === "name" ? (
                            <PersonTimesheet
                              employeeId={row.employeeId}
                              month={month}
                            >
                              {row.name}
                            </PersonTimesheet>
                          ) : (
                            payrollValueOf(row, key, timeFormat)
                          )}
                        </td>
                      ))}
                      <td>{closeStageLabels[stageIn(row)]}</td>
                      <td>
                        {!canManage ? null : stageIn(row) ===
                          CloseStage.approved ? (
                          <button
                            type="button"
                            aria-label={`${row.employeeId}を締める`}
                            onClick={() => askClose(row.employeeId)}
                          >
                            締める
                          </button>
                        ) : stageIn(row) === CloseStage.closed ? (
                          <button
                            type="button"
                            aria-label={`${row.employeeId}の締めを解除する`}
                            onClick={() => {
                              // 同じ人の欄が開いている時は、書いた理由を残す
                              if (
                                confirm?.kind !== "reopen" ||
                                confirm.employeeId !== row.employeeId
                              )
                                setReopenReason("");
                              setConfirm({
                                kind: "reopen",
                                employeeId: row.employeeId,
                              });
                            }}
                          >
                            解除する
                          </button>
                        ) : null}
                      </td>
                      {columns.map(([label, key]) => (
                        <td key={label} className={numberClass(shownRows, key)}>
                          {payrollValueOf(row, key, timeFormat)}
                        </td>
                      ))}
                    </tr>
                    {/* 締める前の確かめは、セルの中ではなく、その人の下の行に表の幅で出す（PURE の P-11、AC-G22） */}
                    {confirm?.kind === "reopen" &&
                      confirm.employeeId === row.employeeId && (
                        <tr className="close-warning-row">
                          <td colSpan={columns.length + 4}>
                            <CloseWarningConfirm
                              notice={`${row.name}さんの${month}分の締めを解除します。未確定に戻り、締めた時に残した数は消えて、今の計算に戻ります。`}
                              warnings={[]}
                              proceedLabel="締めの解除を確定する"
                              onProceed={() => reopenOne(row.employeeId)}
                              onCancel={fold}
                              reason={{
                                label: `${row.employeeId}の解除の理由（必須）`,
                                value: reopenReason,
                                onChange: setReopenReason,
                                errorPropsOf: reasonErrorPropsOf(
                                  row.employeeId,
                                ),
                              }}
                            />
                          </td>
                        </tr>
                      )}
                    {confirm?.kind === "one" &&
                      confirm.employeeId === row.employeeId && (
                        <tr className="close-warning-row">
                          <td colSpan={columns.length + 4}>
                            {/* 知らせが無い時は、誤りと同じ赤い囲みにしない */}
                            {confirm.warnings.length === 0 ? (
                              <ConfirmBox
                                confirmLabel="月の締めを確定する"
                                onConfirm={() =>
                                  closeOne(row.employeeId, false, "")
                                }
                                onCancel={fold}
                              >
                                <p>
                                  {row.name}さんの{month}分を締めます。
                                </p>
                              </ConfirmBox>
                            ) : (
                              <CloseWarningConfirm
                                warnings={confirm.warnings}
                                proceedLabel="このまま締める"
                                onProceed={() =>
                                  closeOne(
                                    row.employeeId,
                                    true,
                                    closeReason.text,
                                  )
                                }
                                onCancel={() => {
                                  // 閉じた時は理由も消し、別の人の締めに残さない
                                  fold();
                                  setCloseReason({ of: "", text: "" });
                                }}
                                reason={
                                  attentionDaysToPass(state.dependencies, {
                                    action: CloseAction.close,
                                    employeeId: row.employeeId,
                                    month,
                                  }) > 0
                                    ? {
                                        value: closeReason.text,
                                        errorPropsOf: reasonErrorPropsOf(
                                          row.employeeId,
                                        ),
                                        onChange: (text) =>
                                          setCloseReason({
                                            ...closeReason,
                                            text,
                                          }),
                                      }
                                    : undefined
                                }
                              />
                            )}
                          </td>
                        </tr>
                      )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </TableScroll>
          {shownRows.length === 0 && (
            <div className="empty">
              <p>
                {rows.length === 0
                  ? "この月に対象の人はいません。"
                  : "当てはまる人はいません。"}
              </p>
              {rows.length > 0 && (
                <button type="button" onClick={() => setStage(undefined)}>
                  すべてを見る
                </button>
              )}
            </div>
          )}
          <details>
            <summary>給与向けのCSVの列の意味</summary>
            <dl>
              {payrollColumns.map(([label, key]) => (
                <div key={key}>
                  <dt>{label}</dt>
                  <dd>{payrollColumnNotes[key]}</dd>
                </div>
              ))}
            </dl>
          </details>
          <details>
            <summary>月の締めの流れ</summary>
            <ol>
              <li>従業員が、勤務表のタブでその月を確定する</li>
              <li>上長が、承認のタブの「月の確定」で承認する</li>
              <li>
                人事・労務が、下の表で締めの状態が「上長が承認」の人の「締める」を押す
              </li>
              <li>
                全員を締めたら、給与ソフトが取り込める時間の形を選び、「給与向けのCSVを書き出す」を押して、給与ソフトに取り込む。列の意味は表の下にある
              </li>
            </ol>
          </details>
        </>
      )}
    </section>
  );
}

/**
 * パソコンの使用時間の記録の読み込み。打刻と30分以上違う日に、勤務表で「パソコンとの差」の印を付ける
 * 要件 A-08、AC-A09、AC-A10、対応表の L-32
 */
function PcLogImport({ state, user, onError, onDone }: FormProps) {
  const importCsv = async (file: File | undefined) => {
    if (!file) return;
    const csv = await file.text();
    let count = 0;
    const message = state.run(() => {
      count = importPcLogs(state.dependencies, user, csv);
    });
    onError(message);
    onDone(
      message === undefined
        ? `パソコンの記録を${count}件読み込みました。`
        : undefined,
    );
  };
  return (
    <>
      <h3>パソコンの記録との照合</h3>
      <label>
        パソコンの記録のCSVを読み込む
        <input
          type="file"
          accept=".csv,text/csv"
          onChange={(event) => void importCsv(event.target.files?.[0])}
        />
      </label>
      <LongHint summary="パソコンのログオンとログオフを読み込み、出勤や退勤と30分以上離れた日に、勤務表で「パソコンとの差」の印を付けます。">
        会社のパソコンの管理の仕組みから、「{pcLogCsvHeader.join(",")}
        」の4列で、人と日ごとに最初のログオンと最後のログオフ（時:分）を書き出して読み込みます。同じ人と日は読み込み直しで置き換えます。
      </LongHint>
    </>
  );
}

/** 給与向けのCSVを、全員を締めた月だけ書き出す決まり。要件 G-09、AC-G14 */
function PayrollExportRuleForm({ state, user, onError, onDone }: FormProps) {
  const current =
    state.dependencies.repositories.settings.get().closedPayrollExportOnly ===
    true;
  const [only, setOnly] = useState(current);
  const [note, setNote] = useState<ChangeNote>({});
  const submit = (event: FormEvent) => {
    event.preventDefault();
    let changed = false;
    const message = state.run(() => {
      changed = saveClosedPayrollExportOnly(
        state.dependencies,
        user,
        only,
        note,
      );
    });
    onError(message);
    if (message === undefined) setNote({});
    onDone(
      message !== undefined
        ? undefined
        : !changed
          ? "書き出しの決まりは変わっていません。"
          : only
            ? "全員を締めた月だけ給与向けのCSVを書き出すようにしました。"
            : "未確定の月も、確かめて給与向けのCSVを書き出せるようにしました。",
    );
  };
  return (
    <form onSubmit={submit}>
      <label>
        <input
          type="checkbox"
          checked={only}
          onChange={(e) => setOnly(e.target.checked)}
        />
        全員を締めた月だけ給与向けのCSVを書き出す
      </label>
      <LongHint summary="入れると、締めていない人がいる月は、確かめても書き出せません。">
        途中の数が給与に使われることを防ぎたい会社のための決まりです。
      </LongHint>
      <ChangeNoteFields
        subject="給与向けのCSVの書き出しの決まり"
        note={note}
        onChange={setNote}
      />
      <button type="submit" className="secondary">
        書き出しの決まりを決める
      </button>
    </form>
  );
}

type LayoutRow = Readonly<{ key: string; label: string; on: boolean }>;

/** 今の列の並びに、入れていない列を後ろに足した行 */
function layoutRowsOf(state: AppState): LayoutRow[] {
  const current =
    state.dependencies.repositories.settings.get().payrollLayout ??
    defaultPayrollLayout;
  const unused = defaultPayrollLayout.filter(
    ({ key }) => !current.some((column) => column.key === key),
  );
  return [
    ...current.map((column) => ({ ...column, on: true })),
    ...unused.map((column) => ({ ...column, on: false })),
  ];
}

/**
 * 給与向けのCSVの列の並びと見出しを、給与ソフトの取り込みの形に合わせて決める。要件 G-05、AC-G16
 * 利用者：給与向けのCSVを、給与ソフトに合わせて表計算で並べ替えている人事・労務
 */
function PayrollLayoutForm({ state, user, onError, onDone }: FormProps) {
  const [rows, setRows] = useState(() => layoutRowsOf(state));
  const [note, setNote] = useState<ChangeNote>({});
  const [open, setOpen] = useState(false);
  const nameOf = (key: string) =>
    defaultPayrollLayout.find((column) => column.key === key)?.label ?? key;
  const update = (index: number, change: Partial<LayoutRow>) =>
    setRows(rows.map((row, i) => (i === index ? { ...row, ...change } : row)));
  const move = (index: number, by: -1 | 1) => {
    const to = index + by;
    if (to < 0 || to >= rows.length) return;
    const next = [...rows];
    [next[index], next[to]] = [next[to]!, next[index]!];
    setRows(next);
  };
  const save = (layout: LayoutRow[] | undefined) => {
    let changed = false;
    const message = state.run(() => {
      changed = savePayrollLayout(
        state.dependencies,
        user,
        layout
          ?.filter(({ on }) => on)
          .map(({ key, label }) => ({ key, label })),
        note,
      );
    });
    onError(message);
    if (message !== undefined) return onDone(undefined);
    setNote({});
    setRows(layoutRowsOf(state));
    onDone(
      !changed
        ? "列の並びと見出しは変わっていません。"
        : layout === undefined
          ? "給与向けのCSVの列を、初めの形に戻しました。"
          : "給与向けのCSVの列の並びと見出しを決めました。次の書き出しからこの形になります。",
    );
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    save(rows);
  };
  // 閉じている時は中身を置かない。列の名前の欄が、ほかの欄（対象月など）と取り違えられないようにする
  return (
    <details
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>給与向けのCSVの列の並びと見出し</summary>
      {open && (
        <form onSubmit={submit}>
          <p className="hint">
            使っている給与ソフトの取り込みの形に合わせて、入れる列、並び、見出しの名前を決めます。書き出すたびに表計算で並べ替える手間が無くなります。中身の数は変わりません。
          </p>
          <TableScroll label="給与向けのCSVの列">
            <table className="csv-columns">
              <thead>
                <tr>
                  <th scope="col">入れる列</th>
                  <th scope="col">見出し</th>
                  <th scope="col">並び</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => (
                  <tr key={row.key}>
                    <td>
                      {/* 名前は、表を横に動かしても残る1列目に置く。並びのボタンを押す時に、どの行かが分かる（#673 のレビュー、AC-K105） */}
                      <label>
                        <input
                          type="checkbox"
                          checked={row.on}
                          aria-label={`列「${nameOf(row.key)}」を入れる`}
                          onChange={(e) =>
                            update(index, { on: e.target.checked })
                          }
                        />
                        {nameOf(row.key)}
                      </label>
                    </td>
                    <td>
                      <input
                        value={row.label}
                        maxLength={maxPayrollLabelLength}
                        aria-label={`列「${nameOf(row.key)}」の見出し`}
                        onChange={(e) =>
                          update(index, { label: e.target.value })
                        }
                      />
                    </td>
                    <td>
                      <div className="buttons">
                        <button
                          type="button"
                          className="secondary"
                          aria-label={`列「${nameOf(row.key)}」を上へ`}
                          disabled={index === 0}
                          onClick={() => move(index, -1)}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className="secondary"
                          aria-label={`列「${nameOf(row.key)}」を下へ`}
                          disabled={index === rows.length - 1}
                          onClick={() => move(index, 1)}
                        >
                          ↓
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
          <ChangeNoteFields
            subject="給与向けのCSVの列の並びと見出し"
            note={note}
            onChange={setNote}
          />
          <div className="buttons">
            <button type="submit" className="secondary">
              列の並びと見出しを決める
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => save(undefined)}
            >
              初めの形に戻す
            </button>
          </div>
        </form>
      )}
    </details>
  );
}

function ClosingDayForm({ state, user, onError, onDone }: FormProps) {
  const current = state.dependencies.repositories.settings.get().closingDay;
  const [value, setValue] = useState(
    current === undefined ? monthEnd : String(current),
  );
  const [note, setNote] = useState<ChangeNote>({});
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const message = state.run(() =>
      saveClosingDay(
        state.dependencies,
        user,
        value === monthEnd ? undefined : Number(value),
        note,
      ),
    );
    onError(message);
    if (message === undefined) setNote({});
    onDone(
      message === undefined
        ? `締め日を${value === monthEnd ? "月末" : `${value}日`}にしました。`
        : undefined,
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
      <ChangeNoteFields subject="締め日" note={note} onChange={setNote} />
      <button type="submit" className="secondary">
        締め日を決める
      </button>
    </form>
  );
}
