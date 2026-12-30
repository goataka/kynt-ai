import { leaveTextOn } from "../usecases/leave-text";
import { absenceKindLabels, absenceOn } from "../domain/absence";
import { closedPayrollChangesOf } from "../usecases/payroll";
import { finalizedUntilOf } from "../usecases/work-dates";
import { Fragment, useRef, useState } from "react";
import {
  instantText,
  timeOnWorkDate,
  toBusinessDate,
  toBusinessTime,
} from "../domain/business-date";
import { DayType, dayTypeLabels } from "../domain/calendar";
import { dayNoteLabels, dayNoteOf } from "../domain/substitute-holiday";
import type { Employee } from "../domain/employee";
import {
  annualLeaveAmountText,
  annualLeaveTypeId,
  isTakenBy,
  leaveDaysOf,
} from "../domain/leave";
import { PunchKind, punchKindLabels } from "../domain/punch";
import type { DailyResult } from "../domain/time-calculation";
import { requestStatusLabels } from "../domain/request";
import { unrecordedLabel } from "../domain/attendance-flags";
import { patternLabelOf } from "../domain/shift";
import {
  usesPatterns,
  WorkStyleKind,
  workStyleKindLabels,
} from "../domain/work-style";
import { leaveSummaryOf } from "../usecases/leave";
import { familyLeaveDayHoursOn } from "../usecases/family-leave";
import {
  CloseAction,
  closeStageLabels,
  CloseStage,
} from "../domain/monthly-close";
import {
  changeCloseStage,
  closeWarningsOf,
  closeStageOf,
  sentBackOf,
  currentMonthOf,
  previousMonthLeftOf,
} from "../usecases/monthly-close";
import { attentionByDateOf, monthlyTimesheetOf } from "../usecases/timesheet";
import { monthlyTardinessOf } from "../usecases/tardiness";
import {
  canDecideAbsence,
  setAbsenceDecision,
} from "../usecases/absence-decision";
import {
  noTardiness,
  tardinessLabelsOf,
  tardinessWordsOf,
} from "../domain/tardiness";
import { timesheetWideRoles, visibleEmployeesOf } from "../domain/visibility";
import { formatMinutes } from "./format";
import {
  isTruckDriver,
  monthlyBindingMinutesOf,
  monthlyBindingStatusOf,
} from "../domain/driver-hours";
import { awayDaysOf } from "../domain/away-time";
import { effectivePunchesOf } from "../usecases/attendance";
import { CalculationBasisList } from "./CalculationBasisList";
import { CloseWarningConfirm } from "./CloseWarningConfirm";
import { StatusMessage, useStatusMessage } from "./StatusMessage";
import { PrintableTimesheet } from "./PrintableTimesheet";
import type { AppState } from "./useAppState";
import type { TimesheetTarget } from "./PersonTimesheet";
import type { RequestPrefill } from "./RequestPanel";
import { TableScroll } from "./TableScroll";
import {
  attentionGuidesOf,
  type AttentionGuide,
  attentionRequestOf,
} from "../domain/attention-guide";
import { MonthPicker } from "./MonthPicker";
import { PreviousMonthNote } from "./PreviousMonthNote";
import { useMediaQuery } from "./useMediaQuery";
import { ignoreRepeatedPress } from "./press-guard";
import { DayLabel, DayMarks, TimesheetDayList } from "./TimesheetDayList";

type Props = Readonly<{
  state: AppState;
  user: Employee;
  onError: (message: string | undefined) => void;
  /** 要確認の日から、直す申請の欄へ進む（PURE の P-6、AC-K73） */
  onRequest?: (prefill: RequestPrefill) => void;
  /** ほかの画面の人の名前から開いた時の、その人と月。AC-K91 */
  initial?: TimesheetTarget | undefined;
  /** 開く前の画面へ戻る操作 */
  back?: Readonly<{ label: string; onBack: () => void }> | undefined;
}>;

/**
 * 勤務表の詳しい列。この月に時間のある列だけを最初に出し、ほかは「すべての列を出す」で出す（AC-K77）
 * 出勤、退勤、休憩、実労働、法定外、状態はいつも出す
 */
const detailColumns = [
  {
    key: "scheduledExcess",
    label: "所定外",
    minutesOf: (day: DailyResult) => day.scheduledExcessMinutes,
  },
  {
    key: "night",
    label: "深夜",
    minutesOf: (day: DailyResult) => day.nightMinutes,
  },
  {
    key: "legalHoliday",
    label: "法定休日",
    minutesOf: (day: DailyResult) => day.legalHolidayMinutes,
  },
  {
    key: "scheduledHoliday",
    label: "所定休日",
    minutesOf: (day: DailyResult) => day.scheduledHolidayMinutes,
  },
] as const;

/** 0分は空にして、働いた日の数字を見つけやすくする */
const minutesOrBlank = (minutes: number) =>
  minutes === 0 ? "" : formatMinutes(minutes);

export function TimesheetPanel({
  state,
  user,
  onError,
  onRequest,
  initial,
  back,
}: Props) {
  const today = toBusinessDate(state.dependencies.now());
  const [month, setMonth] = useState(
    () => initial?.month ?? currentMonthOf(state.dependencies),
  );
  // 確定が済んだことを、読み上げにも知らせる。押したボタンは消えるため。AC-K31
  const [status, setStatus] = useStatusMessage();
  const targets = visibleEmployeesOf(
    user,
    state.dependencies.repositories.employees.list(),
    timesheetWideRoles,
    today,
  );
  const [targetId, setTargetId] = useState(initial?.employeeId ?? user.id);
  const [printing, setPrinting] = useState(false);
  const isNarrow = useMediaQuery("(max-width: 60rem)");
  // スマートフォンの幅では、表ではなく1日1行の一覧にする（AC-K84、AC-K109）
  const isPhone = useMediaQuery("(max-width: 37.5rem)");
  const daily = useRef<HTMLDivElement>(null);
  // 値の無い詳しい列（所定外、深夜、休日）は最初は出さない。勤務表の列が多く、実労働の列が右に隠れていたため（PURE の P-3、AC-K77）
  const [showAllColumns, setShowAllColumns] = useState(false);
  const target = targets.find(({ id }) => id === targetId) ?? user;
  const isSelf = target.id === user.id;
  const timesheet = monthlyTimesheetOf(state.dependencies, target, month);
  // オンコールの待機の日。待機は労働時間に数えない。要件 B-11、AC-B38
  const onCallDates = state.dependencies.repositories.onCallDuties
    .listByEmployee(target.id)
    .map(({ date }) => date)
    .filter(
      (date) => timesheet.period.first <= date && date <= timesheet.period.last,
    );
  // 中抜けの時間。休憩と同じく労働時間に数えない。要件 A-12、AC-A12
  const awayDays = awayDaysOf(
    effectivePunchesOf(state.dependencies, target.id),
    finalizedUntilOf(state.dependencies, target.id),
  ).filter(
    ({ date }) =>
      timesheet.period.first <= date && date <= timesheet.period.last,
  );
  const awayMinutes = awayDays.reduce((sum, day) => sum + day.minutes, 0);
  const {
    style,
    styleOn,
    patternOn,
    period,
    result,
    punchesByDate,
    leaves,
    history,
    flexSettlement,
    flexFrame,
    variablePeriod,
  } = timesheet;
  const shownDetail: readonly string[] = detailColumns
    .filter(
      (column) =>
        showAllColumns || result.days.some((day) => column.minutesOf(day) > 0),
    )
    .map((column) => column.key);
  // トラックの運転者の1か月の拘束時間。改善基準告示、AC-F40
  const monthlyBinding = isTruckDriver(target)
    ? monthlyBindingMinutesOf(
        punchesByDate,
        (date) => period.first <= date && date <= period.last,
      )
    : 0;
  // 遅刻、早退、欠勤。要件 A-10
  const tardiness = monthlyTardinessOf(
    state.dependencies,
    target,
    month,
    timesheet,
  );
  const isShift = usesPatterns(style.kind);
  // 振替と代休の印は、別の月の日と入れ替えたものもあるので、その人の申請すべてから探す。要件 D-09
  const allRequests = state.dependencies.repositories.requests
    .list()
    .filter((r) => r.applicantId === target.id);
  const dayTypeLabelOf = (day: (typeof result.days)[number]) => {
    const note = dayNoteOf(day.date, allRequests);
    const label = dayTypeLabels[day.dayType];
    return note === undefined ? label : `${label}（${dayNoteLabels[note]}）`;
  };
  const shiftLabelOf = (date: string) => {
    const pattern = patternOn(date);
    return pattern ? patternLabelOf(pattern) : "";
  };
  const leaveSummary = leaveSummaryOf(state.dependencies, target, today);
  const [closeWarnings, setCloseWarnings] = useState<readonly string[]>();
  const confirmMonth = (warningsAccepted: boolean) => {
    setCloseWarnings(undefined);
    const message = state.run(() =>
      changeCloseStage(state.dependencies, user, {
        action: CloseAction.confirm,
        employeeId: user.id,
        month,
        warningsAccepted,
      }),
    );
    onError(message);
    setStatus(
      message === undefined ? `${month}の勤務表を確定しました。` : undefined,
    );
  };
  const attentionByDate = attentionByDateOf(state.dependencies, target, month);
  // 欠勤と決めた日。本人か上長、人事・労務が決め、決めた人と時刻を本人にも見せる。新-77、AC-A17
  const absenceDecisions = state.dependencies.repositories.absenceDecisions
    .listByEmployee(target.id)
    .filter(({ date }) => period.first <= date && date <= period.last);
  const canDecide = canDecideAbsence(state.dependencies, user, target.id);
  const nameOf = (id: string) =>
    state.dependencies.repositories.employees.list().find((e) => e.id === id)
      ?.name ?? id;
  const decideAbsence = (date: string, absent: boolean) => {
    const message = state.run(() =>
      setAbsenceDecision(state.dependencies, user, {
        employeeId: target.id,
        date,
        absent,
      }),
    );
    onError(message);
    setStatus(
      message === undefined
        ? absent
          ? `${date}を欠勤にしました。`
          : `${date}の欠勤を取り消し、記録なしに戻しました。`
        : undefined,
    );
  };
  const stage = closeStageOf(state.dependencies, target.id, month);
  // 月が変わった後も、自分の先月の確定が残っていれば知らせる。AC-K93
  const previous = previousMonthLeftOf(
    state.dependencies,
    [user],
    [CloseStage.open],
  );
  const sentBack = sentBackOf(state.dependencies, target.id, month);
  const closedChanges =
    stage === CloseStage.closed
      ? closedPayrollChangesOf(state.dependencies, target, month)
      : [];
  const timeOf = (date: string, kind: PunchKind, pick: "first" | "last") => {
    const matched = (punchesByDate.get(date) ?? []).filter(
      (punch) => punch.kind === kind,
    );
    const punch = pick === "first" ? matched[0] : matched.at(-1);
    return punch === undefined ? "" : timeOnWorkDate(punch.punchedAt, date);
  };

  const { leaveTypes } = state.dependencies.repositories.settings.get();
  // 育児休業や休職などの期間の日は、その種類を休暇と同じ欄に出す。AC-E24
  const leaveLabelsOf = (date: string) => {
    const absence = absenceOn(target.absencePeriods, date);
    return [
      ...(absence === undefined ? [] : [absenceKindLabels[absence.kind]]),
      ...leaves
        .filter((leave) => leave.date === date)
        .map(
          (leave) =>
            `${leaveTypes.find(({ id }) => id === leave.typeId)?.name ?? leave.typeId}（${leaveTextOn(state.dependencies, target.id, date, leave)}）`,
        ),
    ];
  };
  // 取得の日数は今日までの日だけを数え、先の予定は入れない。D-024
  const annualLeaveDays = leaves
    .filter(
      (leave) => leave.typeId === annualLeaveTypeId && isTakenBy(leave, today),
    )
    .reduce((sum, leave) => sum + leaveDaysOf(leave.unit), 0);

  const workStyleLabel =
    style.name === workStyleKindLabels[style.kind]
      ? style.name
      : `${style.name}（${workStyleKindLabels[style.kind]}）`;

  // 状態の欄の印。手を打つ要る印（要確認）は注意の色、休暇や遅刻などの知らせは灰色で分ける（AC-K57）
  const marksOf = (date: string) => [
    ...leaveLabelsOf(date).map((label) => ({ label, needsAttention: false })),
    ...tardinessLabelsOf(
      tardiness.days.get(date) ?? noTardiness,
      style.kind,
    ).map((label) => ({ label, needsAttention: false })),
    ...(attentionByDate.get(date) ?? []).map((label) => ({
      label,
      needsAttention: true,
    })),
  ];
  // その日にできる操作。申請へ、欠勤にする、欠勤を取り消す
  const actionsOf = (date: string) => {
    // 本人の勤務表では、直す申請の欄へ日と種類を入れて進める（PURE の P-6、AC-K73）
    const request =
      onRequest && isSelf
        ? (attentionByDate.get(date) ?? [])
            .map(attentionRequestOf)
            .find((r) => r !== undefined)
        : undefined;
    // 記録なしの日を欠勤と決める。打刻を忘れた日は申請へで直す。締めた月は変えない（新-77、AC-A17）
    const canChangeAbsence = canDecide && stage !== CloseStage.closed;
    const canDecideAbsent =
      canChangeAbsence && tardiness.days.get(date)?.noRecord === true;
    const canUndoAbsent =
      canChangeAbsence && absenceDecisions.some((d) => d.date === date);
    const requestAction = request && (
      <button
        type="button"
        className="link-button"
        aria-label={`${date}の申請へ`}
        onClick={() =>
          onRequest?.({
            date,
            ...request,
            scheduledTime:
              request.punchKind === "clockOut"
                ? styleOn(date).endTime
                : request.punchKind === "clockIn"
                  ? styleOn(date).startTime
                  : undefined,
          })
        }
      >
        申請へ
      </button>
    );
    const decisions = (canDecideAbsent || canUndoAbsent) && (
      <>
        {canDecideAbsent && (
          <button
            type="button"
            className="link-button"
            aria-label={`${date}を欠勤にする`}
            onClick={(event) => {
              // 押すと同じ所が「欠勤を取り消す」に替わる。続けて押した分で取り消さない（D-091）
              ignoreRepeatedPress(event);
              decideAbsence(date, true);
            }}
          >
            欠勤にする
          </button>
        )}
        {canUndoAbsent && (
          <button
            type="button"
            className="link-button"
            aria-label={`${date}の欠勤を取り消す`}
            onClick={(event) => {
              ignoreRepeatedPress(event);
              decideAbsence(date, false);
            }}
          >
            欠勤を取り消す
          </button>
        )}
      </>
    );
    if (!requestAction && !decisions) return undefined;
    return { request: requestAction, decisions };
  };
  /** 表の1つの欄に並べる、その日の操作 */
  const actionCell = (actions: ReturnType<typeof actionsOf>) =>
    actions && (
      <span className="day-actions">
        {actions.request}
        {actions.decisions}
      </span>
    );
  const actionsByDate = new Map(
    result.days.map((day) => [day.date, actionsOf(day.date)]),
  );
  // 操作は、パソコンでは右の端に留まる列にそろえ、狭い幅では横に動かさずに押せるよう日付の欄に置く（AC-K84）
  const hasActionColumn =
    !isNarrow &&
    [...actionsByDate.values()].some((actions) => actions !== undefined);
  /** 最初の要確認の日の行へ動く。続けて押した分で「欠勤にする」などが押されないよう、ボタンには移らない（D-091、AC-K108） */
  const goToAttention = () => {
    const row = daily.current?.querySelector<HTMLElement>(".needs-attention");
    if (!row) return;
    row.scrollIntoView({ block: "center" });
    row.focus({ preventScroll: true });
  };

  // 期間が終わった月は、パソコンでは印刷と確定を上の帯に置く。期間の途中と、狭い幅では表と合計の後ろに置く（AC-K46）
  const closeAtTop = !isNarrow && period.last < today;
  const printButton = (
    <button type="button" onClick={() => setPrinting(true)}>
      印刷用に開く
    </button>
  );
  const isAsking = closeWarnings !== undefined;
  const confirmButton = isSelf &&
    stage === CloseStage.open &&
    (closeAtTop || !isAsking) && (
      <button
        type="button"
        // 確かめを開いた時に、続けて押した所へ「印刷用に開く」が動いてこないよう、見えなくしても場所は残す（D-091、AC-K46）
        style={isAsking ? { visibility: "hidden" } : undefined}
        onClick={() => {
          // 期間の途中や要確認の日がある時は、先に知らせを出す。AC-G12
          // 知らせが無い時も、押し間違えで確定しないよう、確定の前に一度確かめる。AC-G15、不具合 D-035
          setCloseWarnings(
            closeWarningsOf(
              state.dependencies,
              user.id,
              month,
              CloseAction.confirm,
            ),
          );
        }}
      >
        この月の勤務表を確定する
      </button>
    );
  // 右に寄せる上の帯では、確定が消えても動かないよう、印刷を右の端に置く
  const closeButtons = closeAtTop ? (
    <div className="buttons">
      {confirmButton}
      {printButton}
    </div>
  ) : (
    <div className="buttons">
      {printButton}
      {confirmButton}
    </div>
  );
  const closeMessages = (
    <>
      {closeWarnings !== undefined && (
        <CloseWarningConfirm
          warnings={closeWarnings}
          notice={`${month}分の勤務表を確定し、上長に出します。確定した後に直す時は、上長に差し戻してもらいます。`}
          proceedLabel={
            closeWarnings.length > 0 ? "このまま確定する" : "確定する"
          }
          onProceed={() => confirmMonth(closeWarnings.length > 0)}
          onCancel={() => setCloseWarnings(undefined)}
        />
      )}
      <StatusMessage shown={status} />
    </>
  );

  if (printing) {
    return (
      <section aria-labelledby="timesheet-heading">
        <h2 id="timesheet-heading">勤務表（印刷用）</h2>
        <div className="buttons no-print">
          <button type="button" onClick={() => window.print()}>
            印刷する
          </button>
          <button type="button" onClick={() => setPrinting(false)}>
            勤務表に戻る
          </button>
        </div>
        <PrintableTimesheet
          target={target}
          month={month}
          period={period}
          style={style}
          result={result}
          stageLabel={closeStageLabels[stage]}
          printedOn={today}
          timeOf={(date, kind) =>
            timeOf(
              date,
              kind === "clockIn" ? PunchKind.clockIn : PunchKind.clockOut,
              kind === "clockIn" ? "first" : "last",
            )
          }
          noteOf={(date) => leaveLabelsOf(date).join("、")}
          annualLeaveDays={annualLeaveDays}
        />
      </section>
    );
  }

  return (
    <section aria-labelledby="timesheet-heading">
      {/* 見出しと、人と月を選ぶ欄を1本の帯に並べ、日の行を1画面目に入れる（使いやすさの目標 T-3） */}
      {back && (
        <button type="button" className="back-button" onClick={back.onBack}>
          {`${back.label}に戻る`}
        </button>
      )}
      <div className="month-bar">
        <h2 id="timesheet-heading">勤務表</h2>
        {targets.length > 1 && (
          <label>
            対象の人
            <select
              value={target.id}
              onChange={(event) => setTargetId(event.target.value)}
            >
              {targets.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.id} {e.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <MonthPicker label="月" value={month} onChange={setMonth} />
        <p className="hint">
          <span>
            集計期間：{period.first}から{period.last}
          </span>
          <span>勤務形態：{workStyleLabel}</span>
          {flexSettlement && (
            <span>
              清算期間：{flexSettlement.months[0]}から
              {flexSettlement.months.at(-1)}の{flexSettlement.months.length}
              か月のうち{flexSettlement.index + 1}か月目
              {flexSettlement.settlement.isLast
                ? "（清算する月）"
                : "（週平均50時間を超えた分を法定外にする月）"}
            </span>
          )}
          {variablePeriod && (
            <span>
              対象期間：{variablePeriod.months[0]}から
              {variablePeriod.months.at(-1)}の{variablePeriod.months.length}
              か月のうち{variablePeriod.index + 1}か月目
              {variablePeriod.variablePeriod.isLast
                ? "（総枠で清算する月）"
                : ""}
            </span>
          )}
        </p>
        <details className="table-legend">
          <summary>表の見方</summary>
          <p className="hint">
            出勤や退勤の欄が空いている日は、打刻が無い日です。休暇の日は、状態の欄に休暇の名前が出ます。出勤日に打刻も休暇も無いまま過ぎた日は、状態の欄に「
            {unrecordedLabel}
            」と出ます。欠勤とするかは会社の決まりで決め、打刻を忘れた時は打刻修正を申請します。
          </p>
        </details>
        {closeAtTop && closeButtons}
      </div>
      {closeAtTop && closeMessages}
      {isSelf &&
        month === currentMonthOf(state.dependencies) &&
        previous.employeeIds.length > 0 && (
          <PreviousMonthNote
            month={previous.month}
            text={
              sentBackOf(state.dependencies, user.id, previous.month)
                ? "の勤務表は、差し戻されています。"
                : "の勤務表は、まだ確定していません。"
            }
            onOpen={setMonth}
          />
        )}
      {/* 差し戻された月は、誰がいつ、なぜ戻したかを出す。本人が直す所を探さずに済むようにする（新-89、AC-G26） */}
      {sentBack && (
        <div className="sent-back" role="note" aria-label="差し戻し">
          <p>{`${nameOf(sentBack.by)}さんが${instantText(sentBack.at)}に差し戻しました。${sentBack.comment === "" ? "" : "伝えること："}`}</p>
          {sentBack.comment !== "" && <p>{sentBack.comment}</p>}
        </div>
      )}
      <dl className="summary-tiles" aria-label={`${month}の合計`}>
        <div>
          <dt>実労働</dt>
          <dd>{formatMinutes(result.actualMinutes)}</dd>
        </div>
        <div>
          <dt>法定外</dt>
          <dd>{formatMinutes(result.legalOvertimeMinutes)}</dd>
        </div>
        <div className="tile-work-days">
          <dt>出勤日数</dt>
          <dd>{result.workDays}日</dd>
        </div>
        {/* 要確認の日が何日あるかを上に出し、押すと最初の日へ動く。月の確定の前の知らせと同じ数え方（AC-G12、AC-K108） */}
        <div
          className={attentionByDate.size > 0 ? "tile-attention" : undefined}
        >
          <dt>要確認</dt>
          <dd>
            {attentionByDate.size > 0 ? (
              <button
                type="button"
                aria-label={`要確認${attentionByDate.size}日。最初の日へ動く`}
                onClick={goToAttention}
              >
                {attentionByDate.size}日
              </button>
            ) : (
              "0日"
            )}
          </dd>
        </div>
        <div>
          <dt>締め</dt>
          <dd className="tile-words">
            {/* 狭い画面で2行になる時は、「本人が」と「確定」の間で分ける */}
            {closeStageLabels[stage].split(/(?<=が)/).map((words, index) => (
              <Fragment key={words}>
                {index > 0 && <wbr />}
                {words}
              </Fragment>
            ))}
          </dd>
        </div>
      </dl>
      <div ref={daily}>
        {isPhone ? (
          <TimesheetDayList
            key={`${target.id}:${month}`}
            label={`${target.name}さんの${month}の勤務表`}
            days={result.days.map((day) => {
              const actions = actionsByDate.get(day.date);
              return {
                date: day.date,
                isHoliday: day.dayType !== DayType.workday,
                needsAttention: attentionByDate.has(day.date),
                plan:
                  isShift && shiftLabelOf(day.date) !== ""
                    ? shiftLabelOf(day.date)
                    : day.dayType === DayType.workday
                      ? ""
                      : dayTypeLabelOf(day),
                start: timeOf(day.date, PunchKind.clockIn, "first"),
                end: timeOf(day.date, PunchKind.clockOut, "last"),
                actual: minutesOrBlank(day.actualMinutes),
                marks: marksOf(day.date),
                details: [
                  ["区分", dayTypeLabelOf(day)],
                  ["シフト", isShift ? shiftLabelOf(day.date) : ""],
                  ["実労働", minutesOrBlank(day.actualMinutes)],
                  ["休憩", minutesOrBlank(day.breakMinutes)],
                  ["法定外", minutesOrBlank(day.legalOvertimeMinutes)],
                  ...detailColumns.map(
                    ({ label, minutesOf }) =>
                      [label, minutesOrBlank(minutesOf(day))] as const,
                  ),
                ],
                request: actions?.request,
                decisions: actions?.decisions,
              };
            })}
          />
        ) : (
          <TableScroll label={`${target.name}さんの${month}の勤務表`}>
            <table className="dense timesheet-table">
              <caption className="sr-only">{`${target.name}さんの${month}の勤務表`}</caption>
              <thead>
                <tr>
                  <th>日付</th>
                  <th>区分</th>
                  {isShift && <th>シフト</th>}
                  <th className="num">出勤</th>
                  <th className="num">退勤</th>
                  <th className="num">休憩</th>
                  <th className="num">実労働</th>
                  {shownDetail.includes("scheduledExcess") && (
                    <th className="num">所定外</th>
                  )}
                  <th className="num">法定外</th>
                  {shownDetail.includes("night") && (
                    <th className="num">深夜</th>
                  )}
                  {shownDetail.includes("legalHoliday") && (
                    <th className="num">法定休日</th>
                  )}
                  {shownDetail.includes("scheduledHoliday") && (
                    <th className="num">所定休日</th>
                  )}
                  <th>状態</th>
                  {hasActionColumn && <th className="action-column">操作</th>}
                </tr>
              </thead>
              <tbody>
                {result.days.map((day) => {
                  // 打刻漏れや申請の無い残業など、手を打つ要る日は、右端の状態の列まで動かさなくても分かるよう、
                  // 日付の横に印を付け、行に色を付ける。休暇の名前だけの日は知らせで、印は付けない（AC-K57）
                  const needsAttention = attentionByDate.has(day.date);
                  const actions = actionsByDate.get(day.date);
                  return (
                    <tr
                      key={day.date}
                      tabIndex={needsAttention ? -1 : undefined}
                      className={
                        [
                          needsAttention ? "needs-attention" : "",
                          day.dayType === DayType.workday ? "" : "holiday-row",
                        ]
                          .filter(Boolean)
                          .join(" ") || undefined
                      }
                    >
                      <td className="day-cell">
                        <DayLabel date={day.date} />
                        {needsAttention && " "}
                        {needsAttention && (
                          <span className="day-flag">要確認</span>
                        )}
                        {!hasActionColumn && actionCell(actions)}
                      </td>
                      <td>{dayTypeLabelOf(day)}</td>
                      {isShift && <td>{shiftLabelOf(day.date)}</td>}
                      <td className="num">
                        {timeOf(day.date, PunchKind.clockIn, "first")}
                      </td>
                      <td className="num">
                        {timeOf(day.date, PunchKind.clockOut, "last")}
                      </td>
                      <td className="num">
                        {minutesOrBlank(day.breakMinutes)}
                      </td>
                      <td className="num">
                        {minutesOrBlank(day.actualMinutes)}
                      </td>
                      {shownDetail.includes("scheduledExcess") && (
                        <td className="num">
                          {minutesOrBlank(day.scheduledExcessMinutes)}
                        </td>
                      )}
                      <td className="num">
                        {minutesOrBlank(day.legalOvertimeMinutes)}
                      </td>
                      {shownDetail.includes("night") && (
                        <td className="num">
                          {minutesOrBlank(day.nightMinutes)}
                        </td>
                      )}
                      {shownDetail.includes("legalHoliday") && (
                        <td className="num">
                          {minutesOrBlank(day.legalHolidayMinutes)}
                        </td>
                      )}
                      {shownDetail.includes("scheduledHoliday") && (
                        <td className="num">
                          {minutesOrBlank(day.scheduledHolidayMinutes)}
                        </td>
                      )}
                      <td>
                        <DayMarks marks={marksOf(day.date)} />
                      </td>
                      {hasActionColumn && (
                        <td className="action-column">{actionCell(actions)}</td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableScroll>
        )}
      </div>
      {/* 表の上に置くと、スマートフォンで最初の行が画面の下に押し出されるので、表の後ろに置く（AC-K46） */}
      {(() => {
        const hidden = detailColumns.filter(
          (column) => !result.days.some((day) => column.minutesOf(day) > 0),
        );
        return (
          !isPhone &&
          hidden.length > 0 && (
            <p className="hint">
              {showAllColumns
                ? "すべての列を出しています。"
                : `この月に時間の無い列（${hidden.map((c) => c.label).join("、")}）は隠しています。`}{" "}
              <button
                type="button"
                className="link-button"
                aria-pressed={showAllColumns}
                onClick={() => setShowAllColumns(!showAllColumns)}
              >
                {showAllColumns ? "時間の無い列を隠す" : "すべての列を出す"}
              </button>
            </p>
          )
        );
      })()}
      <AttentionGuideList
        guides={attentionGuidesOf(attentionByDate)}
        isSelf={isSelf}
      />
      {absenceDecisions.length > 0 && (
        <section aria-labelledby="absence-decisions-heading">
          <h3 id="absence-decisions-heading">欠勤と決めた日</h3>
          <ul>
            {absenceDecisions.map((decision) => (
              <li key={decision.id}>
                {`${decision.date}：${nameOf(decision.decidedBy)}が${instantText(decision.decidedAt)}に決めた`}
              </li>
            ))}
          </ul>
        </section>
      )}
      <h3>この月の合計と確定</h3>
      <dl className="totals">
        <dt>出勤日数</dt>
        <dd>{result.workDays}日</dd>
        <dt>実労働</dt>
        <dd>{formatMinutes(result.actualMinutes)}</dd>
        <dt>労働時間</dt>
        <dd>{formatMinutes(result.workingMinutes)}</dd>
        <dt>所定外</dt>
        <dd>{formatMinutes(result.scheduledExcessMinutes)}</dd>
        <dt>法定外</dt>
        <dd>{formatMinutes(result.legalOvertimeMinutes)}</dd>
        <dt>うち60時間超</dt>
        <dd>{formatMinutes(result.overSixtyHoursMinutes)}</dd>
        <dt>深夜</dt>
        <dd>{formatMinutes(result.nightMinutes)}</dd>
        <dt>深夜を含む勤務の日数</dt>
        <dd>{result.nightWorkDays}日</dd>
        {result.visitCount > 0 && (
          <>
            <dt>訪問の件数</dt>
            <dd>{result.visitCount}件</dd>
            <dt>訪問先の間の移動（実労働に含む）</dt>
            <dd>{formatMinutes(result.visitTravelMinutes)}</dd>
          </>
        )}
        <dt>法定休日</dt>
        <dd>{formatMinutes(result.legalHolidayMinutes)}</dd>
        <dt>所定休日</dt>
        <dd>{formatMinutes(result.scheduledHolidayMinutes)}</dd>
        <dt>{tardinessWordsOf(style.kind).late}</dt>
        <dd>
          {tardiness.totals.lateCount}回（
          {formatMinutes(tardiness.totals.lateMinutes)}）
        </dd>
        <dt>{tardinessWordsOf(style.kind).early}</dt>
        <dd>
          {tardiness.totals.earlyCount}回（
          {formatMinutes(tardiness.totals.earlyMinutes)}）
          {style.kind === WorkStyleKind.flex &&
            "。総労働時間で精算するので、控除の元にはしません"}
        </dd>
        <dt>欠勤</dt>
        <dd>{tardiness.totals.absentDays}日</dd>
        <dt>有休取得日数</dt>
        <dd>{annualLeaveDays}日</dd>
        <dt>年休の今日の時点の残り</dt>
        <dd>
          {annualLeaveAmountText(
            leaveSummary.balance.remaining,
            familyLeaveDayHoursOn(state.dependencies, target, today),
          )}
        </dd>
        <dt>年休の承認済みの予定を引いた残り</dt>
        <dd>
          {annualLeaveAmountText(
            leaveSummary.planned.remaining,
            familyLeaveDayHoursOn(state.dependencies, target, today),
          )}
        </dd>
        {awayDays.length > 0 && (
          <>
            <dt>中抜け</dt>
            <dd>
              {formatMinutes(awayMinutes)}（
              {awayDays
                .map((d) => `${d.date.slice(5)} ${formatMinutes(d.minutes)}`)
                .join("、")}
              ）
            </dd>
          </>
        )}
        {onCallDates.length > 0 && (
          <>
            <dt>オンコールの待機</dt>
            <dd>
              {onCallDates.length}日（
              {onCallDates.map((d) => d.slice(5)).join("、")}）
            </dd>
          </>
        )}
      </dl>
      {target.driver === true && !isTruckDriver(target) && (
        <>
          <h3>改善基準告示（自動車の運転者）</h3>
          <p className="hint">
            {target.driverVehicle === undefined
              ? "運転する車の種類が選ばれていないため、拘束時間と休息期間は見ていません。社員の画面で、運転する車にトラックを選ぶと見ます。"
              : "バスとタクシーの運転者の拘束時間と休息期間の基準には、まだ対応していません。トラックの運転者とは上限が違うため、ここでは比べません。"}
          </p>
        </>
      )}
      {isTruckDriver(target) && (
        <>
          <h3>改善基準告示（トラックの運転者）</h3>
          <p className="hint">
            出勤から退勤まで（休憩を含む）の拘束時間と、退勤から次の出勤までの休息期間を、打刻から見ます。1日の拘束時間が15時間を超えた日と、休息期間が9時間に足りない日は、要確認になります。運転時間と連続運転時間は運行の記録が要るため見ません。長距離の特例、休息期間の分割、2人乗務などの特例も見ません。
          </p>
          <dl className="totals" aria-label="改善基準告示の1か月の拘束時間">
            <dt>1か月の拘束時間</dt>
            <dd>
              {formatMinutes(monthlyBinding)}（
              {monthlyBindingStatusOf(monthlyBinding)}）
            </dd>
          </dl>
        </>
      )}
      {flexFrame && (
        <>
          <h3>フレックスの総枠までの残り</h3>
          <p className="hint">
            清算期間の法定の総枠（40時間×期間の日数÷7）と、清算期間の初めから今までの総労働（法定休日の分を除く）です。総枠までの残りは、法定外にならずに働ける時間です。会社と決めた所定の総労働時間（働く義務のある時間）は、これより短いことがあります。
            {flexSettlement &&
              "清算期間が1か月を超えるので、各月は週平均50時間を超えた分を先に法定外にし、総枠を超えた残りは期間の最後の月にまとめて清算します。"}
          </p>
          <dl className="totals" aria-label="フレックスの総枠までの残り">
            <dt>清算期間の総枠</dt>
            <dd>{formatMinutes(flexFrame.frameMinutes)}</dd>
            <dt>今までの総労働</dt>
            <dd>{formatMinutes(flexFrame.workedMinutes)}</dd>
            <dt>総枠までの残り</dt>
            <dd>{formatMinutes(flexFrame.remainingMinutes)}</dd>
            <dt>総枠を超えた時間</dt>
            <dd>{formatMinutes(flexFrame.excessMinutes)}</dd>
          </dl>
        </>
      )}
      <p>締めの状態：{closeStageLabels[stage]}</p>
      {/* 締めた時の値と今の計算が違えば知らせる。給与向けの CSV は締めた時の値で出す（新-72、AC-G23） */}
      {closedChanges.length > 0 && (
        <p className="warning" role="note" aria-label="締めた時の値との違い">
          締めた時の値から、今の計算で変わった項目があります：
          {closedChanges.join("、")}
          。給与向けのCSVは締めた時の値で出します。上の勤務表は今の計算です。
        </p>
      )}
      {!closeAtTop && closeButtons}
      {!closeAtTop && closeMessages}
      <CalculationBasisList
        state={state}
        employee={target}
        style={style}
        period={period}
      />
      <details>
        <summary>打刻の履歴</summary>
        <p>
          元の打刻は消さずに残します。承認された打刻修正があると、その時刻で計算します。
        </p>
        <TableScroll label={`${month}の打刻の履歴`}>
          <table>
            <caption>{month}の打刻の履歴</caption>
            <thead>
              <tr>
                <th>日時</th>
                <th>種類</th>
                <th>記録</th>
                <th>計算に使う</th>
              </tr>
            </thead>
            <tbody>
              {history.map((entry) => (
                <tr key={entry.id}>
                  <td>
                    {toBusinessDate(entry.punchedAt)}{" "}
                    {toBusinessTime(entry.punchedAt)}
                  </td>
                  <td>
                    {punchKindLabels[entry.kind]}
                    {entry.place === undefined ? "" : `（${entry.place}）`}
                  </td>
                  <td>
                    {entry.requestStatus === undefined
                      ? "打刻"
                      : `打刻修正（${requestStatusLabels[entry.requestStatus]}）`}
                  </td>
                  <td>{entry.used ? "使う" : "使わない"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      </details>
    </section>
  );
}

/**
 * 要確認の印の種類ごとに、日数、何が起きたか、本人と上長・人事がすることを出す。要件 K-27、受け入れ基準 AC-K61
 * 印の無い月は何も出さない
 */
function AttentionGuideList({
  guides,
  isSelf,
}: Readonly<{
  guides: readonly (AttentionGuide & { days: number })[];
  /** 本人が自分の勤務表を見ているか */
  isSelf: boolean;
}>) {
  if (guides.length === 0) return null;
  // 見ている人がすることを先に出し、もう一方は1か所にたたむ。AC-K95
  const [mine, theirs] = isSelf
    ? (["self", "manager"] as const)
    : (["manager", "self"] as const);
  return (
    <section aria-labelledby="attention-guide-heading">
      <h3 id="attention-guide-heading">要確認の日と、すること</h3>
      <ul>
        {guides.map((guide) => (
          <li key={guide.label}>
            <strong>{`${guide.label}（${guide.days}日）`}</strong>：{guide.what}
            <br />
            すること：{guide[mine]}
          </li>
        ))}
      </ul>
      <details>
        <summary>
          {isSelf ? "上長と人事・労務がすること" : "本人がすること"}
        </summary>
        <ul>
          {guides.map((guide) => (
            <li key={guide.label}>
              {guide.label}：{guide[theirs]}
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
