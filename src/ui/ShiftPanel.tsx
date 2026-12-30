import { useEffect, useRef, useState } from "react";
import {
  addDays,
  DayType,
  dayTypeLabels,
  weekdayNames,
  weekdayOf,
} from "../domain/calendar";
import type { Employee } from "../domain/employee";
import { minorShiftNoteOf, minorShiftProblemsOf } from "../domain/minor-worker";
import { patternLabelOf } from "../domain/shift";
import {
  plannedRestShortagesOf,
  restIntervalOf,
} from "../domain/rest-interval";
import {
  patternScheduledMinutesOf,
  type ShiftPattern,
} from "../domain/work-style";
import {
  canAssignShiftsOf,
  previousShiftMonthOf,
  shiftEmployeesFor,
  shiftMonthOf,
} from "../usecases/shifts";
import { closingPeriodOf, monthOfDate } from "../domain/closing";
import { currentMonthOf } from "../usecases/monthly-close";
import { shiftPatternOn, workStyleOf } from "../usecases/timesheet";
import { personalDayTypeFor } from "../usecases/substitute-holiday";
import type { AppState } from "./useAppState";
import { canSeeWorkStyles } from "./WorkStylesPanel";
import { StatusMessage, useStatusMessage } from "./StatusMessage";
import { ShiftCopyToOthers, ShiftFillTools } from "./ShiftBulkTools";
import { ConfirmBox } from "./ConfirmBox";
import { ShiftTeamTable } from "./ShiftTeamTable";
import {
  changedDayCountOf,
  changedPartOf,
  noEdit,
  saveShiftEdits,
  type ShiftEdit,
  type ShiftEdits,
} from "../usecases/shift-team";
import { shiftPlanWarningsOf } from "../usecases/shift-bulk";
import { TableScroll } from "./TableScroll";
import { ignoreRepeatedPress } from "./press-guard";

type Props = Readonly<{
  state: AppState;
  user: Employee;
  onError: (message: string | undefined) => void;
  /** 月ごとの、保存していない変更。ほかの画面へ移っても消えないよう、画面の外で持つ */
  drafts: ShiftDrafts;
  onDrafts: (drafts: ShiftDrafts) => void;
}>;

export type ShiftDrafts = Readonly<Record<string, ShiftEdits>>;

/** シフトの画面を開ける人。人事・労務、システム管理者と、だれかの承認者 */
export function canSeeShifts(
  user: Employee,
  employees: readonly Employee[],
  today: string,
) {
  return employees.some((employee) =>
    canAssignShiftsOf(user, employee, employees, today),
  );
}

/** シフトの割り当て。要件 B-02、受け入れ基準 AC-B05 */
export function ShiftPanel({ state, user, onError, drafts, onDrafts }: Props) {
  const [month, setMonth] = useState(() => currentMonthOf(state.dependencies));
  const targets = shiftEmployeesFor(state.dependencies, user, month);
  const [targetId, setTargetId] = useState<string>();
  const target = targets.find(({ id }) => id === targetId) ?? targets[0];
  const [status, showStatus] = useStatusMessage();
  // 保存した知らせは、押した所の近くに出す。上に出すと、表を下まで送った時に見えない
  const [savedStatus, setSavedStatus] = useStatusMessage();
  const setStatus = (text: string | undefined) => {
    showStatus(text);
    setSavedStatus(undefined);
  };
  // 全員の表で押した人と日。1人ずつ割り当てる所の、その日の欄へ動く
  const [opened, setOpened] = useState<{ date?: string | undefined }>();
  const single = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!opened || !single.current) return;
    const day =
      opened.date === undefined
        ? null
        : single.current.querySelector<HTMLElement>(
            `select[aria-label="${opened.date}の勤務パターン"]`,
          );
    (day ?? single.current.querySelector<HTMLElement>("select"))?.focus();
  }, [opened]);

  const edits = drafts[month] ?? {};
  const setEdit = (employee: Employee, edit: ShiftEdit) => {
    const { [employee.id]: _, ...others } = edits;
    const part = changedPartOf(state.dependencies, employee, month, edit);
    const isChanged =
      Object.keys(part.patternIds).length + Object.keys(part.onCall).length > 0;
    onDrafts({
      ...drafts,
      [month]: isChanged ? { ...others, [employee.id]: part } : others,
    });
  };
  const changed = targets
    .map((employee) => ({
      employee,
      days: changedDayCountOf(
        state.dependencies,
        employee,
        month,
        edits[employee.id],
      ),
    }))
    .filter(({ days }) => days > 0);
  const otherMonths = Object.entries(drafts)
    .filter(
      ([key, value]) =>
        key !== month &&
        // ほかのタブで同じ値が保存された時は、変更が無くなっている
        state.dependencies.repositories.employees
          .list()
          .some(
            (employee) =>
              changedDayCountOf(
                state.dependencies,
                employee,
                key,
                value[employee.id],
              ) > 0,
          ),
    )
    .map(([key]) => key);

  const save = () => {
    const nameOf = (id: string) =>
      targets.find((employee) => employee.id === id)?.name ?? id;
    let result: ReturnType<typeof saveShiftEdits> | undefined;
    const message = state.run(() => {
      result = saveShiftEdits(
        state.dependencies,
        user,
        month,
        Object.fromEntries(
          changed.map(({ employee }) => [
            employee.id,
            edits[employee.id] ?? noEdit,
          ]),
        ),
      );
    });
    if (message !== undefined || result === undefined) {
      onError(message);
      return;
    }
    const { saved, failed } = result;
    onError(
      failed.length === 0
        ? undefined
        : changed.length === 1
          ? failed[0]?.reason
          : `保存できなかった人がいます。${failed.map(({ employeeId, reason }) => `${nameOf(employeeId)}さん：${reason}`).join("")}`,
    );
    // 保存できなかった人の変更だけを残し、直してもう一度保存できるようにする
    onDrafts({
      ...drafts,
      [month]: Object.fromEntries(
        failed.map(({ employeeId }) => [
          employeeId,
          edits[employeeId] ?? noEdit,
        ]),
      ),
    });
    if (saved.length === 0) return;
    const days = saved.reduce((total, one) => total + one.days, 0);
    const who =
      saved.length === 1
        ? `${nameOf(saved[0]?.employeeId ?? "")}さん`
        : `${saved.length}人`;
    showStatus(undefined);
    setSavedStatus(
      `${who}の${month}のシフトを保存しました（${days}日を変えました）。`,
    );
  };

  return (
    <section aria-labelledby="shift-heading">
      <h2 id="shift-heading">シフト</h2>
      {/* 月の欄を先に出し、決まりの説明は畳む（使いやすさの採点 X-19、勤務表の「表の見方」と同じ） */}
      <div className="month-bar">
        <label>
          月
          <input
            type="month"
            value={month}
            onChange={(event) => {
              setStatus(undefined);
              setMonth(event.target.value);
            }}
          />
        </label>
        <details className="table-legend">
          <summary>シフトの決まり</summary>
          <p className="hint">
            勤務形態がシフトの人に、日ごとに勤務パターンを割り当てます。割り当てた日は、そのパターンの始業、終業、休憩で所定労働時間を決めます。割り当ての無い日は、勤務形態の所定で計算します。休日は会社の休日で決めます。
          </p>
          <p className="hint">
            オンコールの待機の日は、「オンコールの待機」に印を付けて保存します。待機した日数は、勤務表と給与向けのCSVに出て、手当の元にできます。待機そのものは労働時間に数えず、呼び出されて働いた時間は打刻で数えます。待機の間に労働から離れることが保障されていない（呼び出しが多い、すぐに着くことを求める、行動を強く制限する）時は、待機も労働時間になりうるので、会社で判断してください。
          </p>
          <p className="hint">
            1か月単位の変形の人は、締めの期間を変形期間として、期間が始まる前に割り当てます。割り当ての無い日は所定0です。所定の合計は総枠（40時間×暦日数÷7）までです。週44時間の特例、妊産婦が請求した時の扱い、期間の途中の入社と退職の清算は扱いません。
          </p>
          <p className="hint">
            1年単位の変形の人は、対象期間の最初の月を期間が始まる前に、2か月目からの月をその月の初日の30日前までに割り当てます。所定は1日10時間、1週52時間、連続して働く日は6日までで、所定の合計は対象期間の総枠までです。対象期間が3か月を超える時は、労働日数と、48時間を超える週の数にも上限があります。特定期間は扱いません。
          </p>
        </details>
      </div>
      <StatusMessage shown={status} />
      {otherMonths.length > 0 && (
        <p role="note">
          {`${otherMonths.join("、")}に、保存していないシフトの変更があります。`}
        </p>
      )}
      {target === undefined ? (
        <p>この月に勤務形態がシフトか変形労働時間制の人はいません。</p>
      ) : (
        <>
          <ShiftTeamTable
            state={state}
            user={user}
            employees={targets}
            month={month}
            onOpen={(employeeId, date) => {
              setStatus(undefined);
              setTargetId(employeeId);
              setOpened({ date });
            }}
            edits={edits}
            onEdit={(employeeId, date, { patternId, onCall }) => {
              const employee = targets.find(({ id }) => id === employeeId);
              if (!employee) return;
              setStatus(undefined);
              const edit = edits[employeeId] ?? noEdit;
              setEdit(employee, {
                patternIds:
                  patternId === undefined
                    ? edit.patternIds
                    : { ...edit.patternIds, [date]: patternId },
                onCall:
                  onCall === undefined
                    ? edit.onCall
                    : { ...edit.onCall, [date]: onCall },
              });
            }}
            onLocked={setStatus}
          />
          <div ref={single}>
            <h3>1人ずつ割り当てる</h3>
            <label>
              対象の人
              <select
                value={target.id}
                onChange={(event) => {
                  setStatus(undefined);
                  setTargetId(event.target.value);
                }}
              >
                {targets.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.id} {e.name}
                  </option>
                ))}
              </select>
            </label>
            <ShiftMonthForm
              key={`${target.id}:${month}:${state.revision}`}
              state={state}
              user={user}
              onStatus={setStatus}
              employee={target}
              month={month}
              canEditPatterns={canSeeWorkStyles(user)}
              edit={edits[target.id] ?? noEdit}
              hasChanges={changed.length > 0}
              onEdit={(edit) => {
                setSavedStatus(undefined);
                setEdit(target, edit);
              }}
            />
          </div>
          {/* 知らせる欄は、文が無い時も同じ所に置いたままにする（StatusMessage） */}
          <div
            className={
              changed.length > 0 || savedStatus ? "save-bar" : undefined
            }
          >
            <StatusMessage shown={savedStatus} />
            {changed.length > 0 && (
              <SaveBar
                people={changed.length}
                days={changed.reduce((total, { days }) => total + days, 0)}
                onSave={save}
                onDiscard={() => {
                  onError(undefined);
                  onDrafts({ ...drafts, [month]: {} });
                }}
              />
            )}
          </div>
        </>
      )}
    </section>
  );
}

/** 保存していない変更がある間、画面の下に留めて出す。全員分を1回で保存する。AC-B45 */
function SaveBar({
  people,
  days,
  onSave,
  onDiscard,
}: Readonly<{
  people: number;
  days: number;
  onSave: () => void;
  onDiscard: () => void;
}>) {
  const [asking, setAsking] = useState(false);
  return (
    <div
      className="save-bar-body"
      role="group"
      aria-label="保存していない変更"
      // 押すと帯の中身が替わるか、帯が消える。続けて押した分で、読む前に捨てたり、下の物を押したりしない（D-091）
      onClick={(event) => {
        if (event.target instanceof Element && event.target.closest("button"))
          ignoreRepeatedPress(event);
      }}
    >
      {asking ? (
        <div className="save-bar-confirm">
          <ConfirmBox
            confirmLabel={`${days}日の変更を捨てる`}
            onConfirm={onDiscard}
            onCancel={() => setAsking(false)}
          >
            {`保存していない${people}人の${days}日の変更を捨て、保存してあるシフトに戻します。`}
          </ConfirmBox>
        </div>
      ) : (
        <>
          <p>{`保存していない変更：${people}人の${days}日`}</p>
          <div className="buttons">
            <button type="button" className="primary" onClick={onSave}>
              シフトを保存する
            </button>
            <button type="button" onClick={() => setAsking(true)}>
              変更を捨てる
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/**
 * 法定休日に勤務パターンを割り当てた時の説明。割り当ては、予定した休日出勤のためにできる（AI の判断 2026-12-14）
 * その日の労働は第35条の休日労働として数え、1か月単位の変形の週の基準に入れない。受け入れ基準 AC-B24、AC-B25
 */
export const legalHolidayAssignmentNote =
  "この日は法定休日です。この日に働いた時間は、法定休日の労働として数えます（労働基準法第35条）。";

/** 休息の注意の文。前の勤務と重なる時は、重なった時間を出す。要件 C-12、AC-C39 */
const restNoteOf = (rest: number, interval: number) =>
  rest < 0
    ? `前の日の勤務と${hoursOf(-rest)}重なっています。会社の休息の時間（${hoursOf(interval)}）も取れないので、組み直してください。`
    : `前の日の勤務の終わりから${hoursOf(rest)}しか空いていません。会社の休息の時間（${hoursOf(interval)}）より短いので、夜勤明けの早番などを組み直せないか確かめてください。`;

const hoursOf = (minutes: number) =>
  `${Math.floor(minutes / 60)}時間${minutes % 60}分`;

/** 選んでいる勤務パターンの所定の合計 */
const scheduledTotalOf = (
  patternIds: readonly string[],
  patterns: readonly ShiftPattern[],
) =>
  patternIds.reduce((total, patternId) => {
    const pattern = patterns.find(({ id }) => id === patternId);
    return total + (pattern ? patternScheduledMinutesOf(pattern) : 0);
  }, 0);

type FormProps = Readonly<{
  state: AppState;
  user: Employee;
  onStatus: (message: string) => void;
  employee: Employee;
  month: string;
  /** 勤務パターンを足せる人か。足せない人には、頼む相手を示す */
  canEditPatterns: boolean;
  /** この人の、保存していない変更。全員の表と同じ物を出し、どちらで変えても同じになる */
  edit: ShiftEdit;
  onEdit: (edit: ShiftEdit) => void;
  /** だれかの保存していない変更があるか */
  hasChanges: boolean;
}>;

function ShiftMonthForm({
  state,
  user,
  onStatus,
  employee,
  month,
  canEditPatterns,
  edit,
  onEdit,
  hasChanges,
}: FormProps) {
  const { closingDay } = state.dependencies.repositories.settings.get();
  const {
    period,
    style,
    patterns,
    days,
    variable,
    staleDates,
    ambiguousDates,
  } = shiftMonthOf(state.dependencies, employee, month);
  const onCall: Readonly<Record<string, boolean>> = Object.fromEntries(
    days.map(({ date, onCall }) => [date, edit.onCall[date] ?? onCall]),
  );
  const patternIds: Readonly<Record<string, string>> = Object.fromEntries(
    days.map(({ date, patternId }) => [
      date,
      edit.patternIds[date] ?? patternId,
    ]),
  );
  // 振替のある人は、振り替えた後の区分を出す。1か月単位の変形の人は、選んでいる割り当てで労働日と休日を出す。要件 B-07、D-09
  const dayTypeOf = personalDayTypeFor(state.dependencies, employee.id, [], {
    employee,
    assignedOf: (date) => (patternIds[date] ?? "") !== "",
  });

  // 前の日の勤務の終わりから、その日の勤務の始まりまでの休息が、会社の休息の時間より短い日。保存は止めない。要件 C-12、AC-C39
  const restInterval = restIntervalOf(
    state.dependencies.repositories.settings.get(),
  );
  // 月の初日は、前の月の最後の日に保存した割り当てからも測る
  const dayBefore = addDays(period.first, -1);
  // 前の月の勤務形態が違うことがあるので、前の月の勤務形態のパターンで読む（D-067）
  const patternBefore = shiftPatternOn(
    state.dependencies,
    employee,
    workStyleOf(
      state.dependencies,
      employee,
      closingPeriodOf(monthOfDate(dayBefore, closingDay), closingDay).first,
    ),
    dayBefore,
  );
  const restShortages = plannedRestShortagesOf(
    [dayBefore, ...days.map(({ date }) => date)],
    (date) =>
      date === dayBefore
        ? patternBefore
        : patterns.find(({ id }) => id === patternIds[date]),
    restInterval,
  );

  // 18歳未満の人の、深夜、法定休日、1週40時間を超える割り当て。保存は止めない。要件 F-08、新-47、AC-F38
  const minorProblems = minorShiftProblemsOf(
    employee,
    days.map(({ date }) => ({
      date,
      pattern: patterns.find(({ id }) => id === patternIds[date]),
      legalHoliday: dayTypeOf(date) === DayType.legalHoliday,
    })),
  );

  // 深夜にかかる勤務パターンが3日続いた日。組む時に気づけるようにする（Muse の検証の指摘、AC-B41）
  const nightStreaks = new Map(
    [
      ...shiftPlanWarningsOf(
        state.dependencies,
        employee,
        month,
        patternIds,
      ).entries(),
    ].flatMap(([date, list]) => {
      const night = list.find((text) => text.startsWith("連続の夜勤"));
      return night ? [[date, night] as const] : [];
    }),
  );

  return (
    <>
      <p>
        勤務形態：{style.name}。集計期間：{period.first}から{period.last}
      </p>
      {variable && (
        <p role="note" aria-label="総枠と所定の合計">
          {variable.yearly &&
            `1年単位の変形の対象期間：${variable.whole.first}から${variable.whole.last}。`}
          {`総枠${hoursOf(variable.frameMinutes)}、選んでいる所定の合計${hoursOf(
            variable.otherMinutes +
              scheduledTotalOf(Object.values(patternIds), patterns),
          )}。`}
          {variable.otherMinutes +
            scheduledTotalOf(Object.values(patternIds), patterns) >
            variable.frameMinutes && "総枠を超えているので保存できません。"}
          {variable.yearly &&
            `この月の割り当ては${variable.yearly.deadline}まで変えられます。1日10時間、1週52時間、連続6日までです。`}
        </p>
      )}
      {staleDates.length > 0 && (
        <p role="alert" aria-label="割り当て直しが要る日">
          {`${staleDates.join("、")}は、前の勤務形態の勤務パターンで割り当てていたので、使っていません。勤務形態「${style.name}」の勤務パターンで割り当て直してください。`}
        </p>
      )}
      {ambiguousDates.length > 0 && (
        <p role="note" aria-label="確かめが要る割り当て">
          {`${ambiguousDates.join("、")}は、勤務形態を変える前の割り当てです。勤務形態「${style.name}」の勤務パターンとして読んでいます。前の勤務形態のつもりで割り当てていたら、割り当て直してください。`}
        </p>
      )}
      {patterns.length === 0 && (
        <p>
          {canEditPatterns
            ? "この勤務形態には勤務パターンがありません。勤務形態のタブで足してください。"
            : "この勤務形態には勤務パターンがありません。人事・労務に、勤務形態のタブで足すよう頼んでください。"}
        </p>
      )}
      {patterns.length > 0 && (
        <ShiftFillTools
          employee={employee}
          dates={days.map(({ date }) => date)}
          patterns={patterns}
          current={patternIds}
          previous={previousShiftMonthOf(state.dependencies, employee, month)}
          onApply={(next) => onEdit({ ...edit, patternIds: next })}
        />
      )}
      {patterns.length > 0 && (
        <ShiftCopyToOthers
          state={state}
          user={user}
          source={employee}
          month={month}
          periodFirst={period.first}
          patternIds={patternIds}
          dirty={hasChanges}
          onDone={onStatus}
        />
      )}
      <TableScroll label={`${employee.name}さんの${month}のシフト`}>
        <table className="shift-table">
          <caption>{`${employee.name}さんの${month}のシフト`}</caption>
          <thead>
            <tr>
              <th>日付</th>
              <th>区分</th>
              <th>勤務パターン</th>
              <th>オンコールの待機</th>
            </tr>
          </thead>
          <tbody>
            {days.map(({ date }) => (
              <tr key={date}>
                {/* スマートフォンの幅では年を隠して曜日を2行目に送り、勤務パターンの欄を広く取る（勤務表の AC-K84 と同じ形）。AC-K90 */}
                <td>
                  <span className="date-year">{date.slice(0, 5)}</span>
                  {date.slice(5)}
                  <span className="date-weekday">
                    （{weekdayNames[weekdayOf(date)]}）
                  </span>
                </td>
                <td>{dayTypeLabels[dayTypeOf(date)]}</td>
                <td>
                  <select
                    aria-label={`${date}の勤務パターン`}
                    value={patternIds[date] ?? ""}
                    onChange={(event) =>
                      onEdit({
                        ...edit,
                        patternIds: {
                          ...edit.patternIds,
                          [date]: event.target.value,
                        },
                      })
                    }
                  >
                    <option value="">なし</option>
                    {patterns.map((pattern) => (
                      <option key={pattern.id} value={pattern.id}>
                        {patternLabelOf(pattern)}
                      </option>
                    ))}
                  </select>
                  {dayTypeOf(date) === DayType.legalHoliday &&
                    (patternIds[date] ?? "") !== "" && (
                      <p
                        className="hint"
                        role="note"
                        aria-label={`${date}の法定休日の注意`}
                      >
                        {legalHolidayAssignmentNote}
                      </p>
                    )}
                  {minorProblems.has(date) && (
                    <p
                      className="hint"
                      role="note"
                      aria-label={`${date}の18歳未満の注意`}
                    >
                      {minorShiftNoteOf(minorProblems.get(date) ?? [])}
                    </p>
                  )}
                  {nightStreaks.has(date) && (
                    <p
                      className="hint"
                      role="note"
                      aria-label={`${date}の連続の夜勤の注意`}
                    >
                      {`深夜にかかる勤務が続いています（${nightStreaks.get(date) ?? ""}）。看護協会の指針では、連続の夜勤は2回までが目安です。夜勤明けの休みを確かめてください。`}
                    </p>
                  )}
                  {restShortages.has(date) && (
                    <p
                      className="hint"
                      role="note"
                      aria-label={`${date}の休息の注意`}
                    >
                      {restNoteOf(restShortages.get(date) ?? 0, restInterval)}
                    </p>
                  )}
                </td>
                <td>
                  <input
                    type="checkbox"
                    aria-label={`${date}のオンコールの待機`}
                    checked={onCall[date] ?? false}
                    onChange={(event) =>
                      onEdit({
                        ...edit,
                        onCall: {
                          ...edit.onCall,
                          [date]: event.target.checked,
                        },
                      })
                    }
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>
    </>
  );
}
