import { flexSettlementMonthsOf } from "../domain/flex-settlement";
import { CancelButton } from "./CancelButton";
import {
  confirmedMonthCountOf,
  reopenedNoticeOf,
} from "../usecases/monthly-close";
import { useState, type FormEvent } from "react";
import type { Employee } from "../domain/employee";
import { patternLabelOf } from "../domain/shift";
import {
  patternFieldOf,
  patternMaxMinutesOf,
  patternScheduledMinutesOf,
  weeklyWorkDaysOf,
  WorkStyleKind,
  workStyleKindLabels,
  usesPatterns,
  type ShiftPattern,
  type WorkStyle,
} from "../domain/work-style";
import { canManageWorkStyles, saveWorkStyle } from "../usecases/work-styles";
import { useFieldErrors } from "./field-error";
import type { AppState, OnFailure } from "./useAppState";
import { OutOfScopeNote } from "./OutOfScope";
import { StatusMessage, useStatusMessage } from "./StatusMessage";
import { ChangeNoteFields } from "./ChangeNoteFields";
import type { ChangeNote } from "../domain/rule-change";
import { TableScroll } from "./TableScroll";

type Props = Readonly<{
  state: AppState;
  user: Employee;
  onError: (message: string | undefined) => void;
}>;

/** 一覧に出す始業と終業、勤務パターン、コアタイム */
function timesOf(style: WorkStyle) {
  const yearly =
    style.kind === WorkStyleKind.variableYearly
      ? `対象期間${style.variablePeriodMonths ?? 0}か月（${style.variablePeriodStartMonth ?? ""}から）`
      : "";
  if (usesPatterns(style.kind) && style.patterns?.length) {
    const patterns = `勤務パターン：${style.patterns.map(patternLabelOf).join("、")}`;
    return yearly ? `${yearly}、${patterns}` : patterns;
  }
  if (yearly) return yearly;
  if (style.kind === WorkStyleKind.flex) {
    const core =
      style.coreStartTime && style.coreEndTime
        ? `コアタイム ${style.coreStartTime}から${style.coreEndTime}`
        : "コアタイムなし";
    const months = flexSettlementMonthsOf(style);
    return months > 1
      ? `${core}、清算期間${months}か月（${style.flexSettlementStartMonth ?? ""}から）`
      : core;
  }
  return style.startTime && style.endTime
    ? `${style.startTime}から${style.endTime}、休憩${style.breakMinutes ?? 0}分`
    : "";
}

/** 勤務形態の管理を見られる人。要件 B-01 から B-06、画面 S-14 */
export const canSeeWorkStyles = canManageWorkStyles;

/**
 * 新しい勤務形態の初めの値。始業、終業、休憩は、所定8時間に合う 9時から18時、休憩60分にする（第34条）
 * 週の所定労働日数は0にして、入れてもらう。週5日を黙って入れると、パートの比例付与が漏れるため（第39条第3項、D-028）
 */
const blank: WorkStyle = {
  id: "",
  name: "",
  kind: WorkStyleKind.fixed,
  scheduledMinutes: 480,
  deemedMinutes: 0,
  startTime: "09:00",
  endTime: "18:00",
  breakMinutes: 60,
  weeklyWorkDays: 0,
};

export function WorkStylesPanel({ state, user, onError }: Props) {
  const styles = state.dependencies.repositories.workStyles.list();
  const [editing, setEditing] = useState<{
    style: WorkStyle;
    isNew: boolean;
  }>();
  const [status, setStatus] = useStatusMessage();

  return (
    <section aria-labelledby="work-styles-heading">
      <h2 id="work-styles-heading">勤務形態</h2>
      <button
        type="button"
        onClick={() => {
          setStatus(undefined);
          setEditing({ style: blank, isNew: true });
        }}
      >
        新しい勤務形態を足す
      </button>
      <StatusMessage shown={status} />
      {editing && (
        <WorkStyleForm
          key={editing.style.id || "new"}
          initial={editing.style}
          isNew={editing.isNew}
          onCancel={() => setEditing(undefined)}
          onSave={(style, note, onFailure) => {
            const confirmedBefore = confirmedMonthCountOf(state.dependencies);
            const message = state.run(
              () => saveWorkStyle(state.dependencies, user, style, note),
              onFailure,
            );
            onError(message);
            if (message === undefined) {
              setEditing(undefined);
              setStatus(
                `${style.id} ${style.name}を保存しました。${reopenedNoticeOf(confirmedBefore, confirmedMonthCountOf(state.dependencies))}`,
              );
            }
          }}
        />
      )}
      <TableScroll label="勤務形態の一覧">
        <table>
          <caption>勤務形態の一覧</caption>
          <thead>
            <tr>
              <th>番号</th>
              <th>名前</th>
              <th>種類</th>
              <th>所定（分）</th>
              <th>週の日数</th>
              <th>みなし（分）</th>
              <th>始業と終業、勤務パターン、コアタイム</th>
              <th>変更</th>
            </tr>
          </thead>
          <tbody>
            {styles.map((style) => (
              <tr key={style.id}>
                <td>{style.id}</td>
                <td className="nowrap">{style.name}</td>
                <td className="nowrap">{workStyleKindLabels[style.kind]}</td>
                <td>{style.scheduledMinutes}</td>
                <td>{weeklyWorkDaysOf(style)}日</td>
                <td>
                  {style.kind === WorkStyleKind.discretionary
                    ? style.deemedMinutes
                    : ""}
                </td>
                <td>{timesOf(style)}</td>
                <td>
                  {/* 行の番号を見える文字で繰り返さず、読み上げではどれかが分かるようにする（採点 X-17、従業員の X-08 と同じ） */}
                  <button
                    type="button"
                    className="nowrap"
                    aria-label={`${style.id}を変える`}
                    onClick={() => {
                      setStatus(undefined);
                      setEditing({ style, isNew: false });
                    }}
                  >
                    変える
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>
      <p className="hint">
        従業員の勤務形態を変える時は、従業員のタブで適用日を付けて足します。締めた月の計算は変わりません。
      </p>
      <OutOfScopeNote id="L-13" />
    </section>
  );
}

type FormProps = Readonly<{
  initial: WorkStyle;
  isNew: boolean;
  onCancel: () => void;
  /** onFailure で、誤りのある欄を受け取る */
  onSave: (style: WorkStyle, note: ChangeNote, onFailure: OnFailure) => void;
}>;

const toNumber = (value: string) => (value === "" ? 0 : Number(value));
const optional = (value: string) => (value === "" ? undefined : value);

/** 足す勤務パターンの番号。P と、使っていない一番小さい数 */
function nextPatternId(patterns: readonly ShiftPattern[]) {
  const used = new Set(patterns.map(({ id }) => id));
  let number = 1;
  while (used.has(`P${number}`)) number += 1;
  return `P${number}`;
}

function WorkStyleForm({ initial, isNew, onCancel, onSave }: FormProps) {
  const [style, setStyle] = useState(initial);
  const [note, setNote] = useState<ChangeNote>({});
  const { record, fieldProps } = useFieldErrors();
  const update = (change: Partial<WorkStyle>) =>
    setStyle((current) => ({ ...current, ...change }));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSave({ ...style, id: style.id.trim() }, note, record());
  };

  return (
    <form onSubmit={submit}>
      <fieldset>
        <legend>{isNew ? "新しい勤務形態" : `${initial.id}を変える`}</legend>
        <label>
          勤務形態の番号（必須）
          <input
            value={style.id}
            disabled={!isNew}
            aria-required="true"
            onChange={(event) => update({ id: event.target.value })}
            {...fieldProps("id", { hint: "work-style-id-hint" })}
          />
        </label>
        <p className="hint" id="work-style-id-hint">
          英数字とハイフンで20文字まで。例：W90。後から変えられません。
        </p>
        <label>
          勤務形態の名前（必須）
          <input
            value={style.name}
            aria-required="true"
            onChange={(event) => update({ name: event.target.value })}
            {...fieldProps("name")}
          />
        </label>
        <label>
          種類
          <select
            value={style.kind}
            onChange={(event) =>
              update({ kind: event.target.value as WorkStyleKind })
            }
            {...fieldProps("kind")}
          >
            {Object.values(WorkStyleKind).map((kind) => (
              <option key={kind} value={kind}>
                {workStyleKindLabels[kind]}
              </option>
            ))}
          </select>
        </label>
        <label>
          1日の所定労働時間（分）
          <input
            type="number"
            min={1}
            max={480}
            value={style.scheduledMinutes}
            onChange={(event) =>
              update({ scheduledMinutes: toNumber(event.target.value) })
            }
            {...fieldProps("scheduledMinutes", { hint: "minutes-hint" })}
          />
        </label>
        <p className="hint" id="minutes-hint">
          時間は分で入れます。例：8時間は480、7時間30分は450。
        </p>
        <label>
          週の所定労働日数
          <input
            type="number"
            min={1}
            max={7}
            value={style.weeklyWorkDays === 0 ? "" : weeklyWorkDaysOf(style)}
            onChange={(event) =>
              update({ weeklyWorkDays: toNumber(event.target.value) })
            }
            {...fieldProps("weeklyWorkDays", { hint: "weekly-days-hint" })}
          />
        </label>
        <p className="hint" id="weekly-days-hint">
          週30時間未満で週4日以下の勤務形態の人には、年次有給休暇を比例付与の表で付与します（労働基準法第39条第3項）。
        </p>
        {style.kind === WorkStyleKind.discretionary && (
          <label>
            みなし時間（分）
            <input
              type="number"
              min={1}
              value={style.deemedMinutes}
              onChange={(event) =>
                update({ deemedMinutes: toNumber(event.target.value) })
              }
              {...fieldProps("deemedMinutes", { hint: "minutes-hint" })}
            />
          </label>
        )}
        {usesPatterns(style.kind) && (
          <PatternsEditor
            patterns={style.patterns ?? []}
            maxHours={patternMaxMinutesOf(style.kind) / 60}
            onChange={(patterns) => update({ patterns })}
            fieldProps={fieldProps}
          />
        )}
        {style.kind === WorkStyleKind.flex && (
          <fieldset>
            <legend>コアタイム（無ければ両方とも空）</legend>
            <label>
              コアタイムの開始
              <input
                type="time"
                value={style.coreStartTime ?? ""}
                onChange={(event) =>
                  update({ coreStartTime: optional(event.target.value) })
                }
                {...fieldProps("coreStartTime")}
              />
            </label>
            <label>
              コアタイムの終了
              <input
                type="time"
                value={style.coreEndTime ?? ""}
                onChange={(event) =>
                  update({ coreEndTime: optional(event.target.value) })
                }
                {...fieldProps("coreEndTime")}
              />
            </label>
          </fieldset>
        )}
        {style.kind === WorkStyleKind.variableYearly && (
          <fieldset>
            <legend>対象期間</legend>
            <label>
              対象期間の月数
              <select
                value={String(style.variablePeriodMonths ?? "")}
                onChange={(event) =>
                  update({
                    variablePeriodMonths:
                      event.target.value === ""
                        ? undefined
                        : Number(event.target.value),
                  })
                }
                {...fieldProps("variablePeriodMonths", {
                  hint: "variable-period-hint",
                })}
              >
                <option value="">選んでください</option>
                {Array.from({ length: 11 }, (_, i) => i + 2).map((months) => (
                  <option key={months} value={String(months)}>
                    {`${months}か月`}
                  </option>
                ))}
              </select>
            </label>
            <label>
              対象期間の起算の月
              <input
                type="month"
                value={style.variablePeriodStartMonth ?? ""}
                onChange={(event) =>
                  update({
                    variablePeriodStartMonth: optional(event.target.value),
                  })
                }
                {...fieldProps("variablePeriodStartMonth", {
                  hint: "variable-period-hint",
                })}
              />
            </label>
            <p id="variable-period-hint" className="hint">
              労使協定を労働基準監督署に届け出ます（労働基準法第32条の4第4項）。勤務パターンは1日10時間まで、割り当ては1週52時間、連続6日までです。対象期間が3か月を超える時は、労働日は1年280日までで、36協定の上限は月42時間、年320時間になります。
            </p>
          </fieldset>
        )}
        {style.kind === WorkStyleKind.flex && (
          <fieldset>
            <legend>清算期間</legend>
            <label>
              清算期間の月数
              <select
                value={String(style.flexSettlementMonths ?? 1)}
                onChange={(event) =>
                  update({ flexSettlementMonths: Number(event.target.value) })
                }
                {...fieldProps("flexSettlementMonths", {
                  hint: "flex-settlement-hint",
                })}
              >
                <option value="1">1か月</option>
                <option value="2">2か月</option>
                <option value="3">3か月</option>
              </select>
            </label>
            {(style.flexSettlementMonths ?? 1) > 1 && (
              <label>
                清算期間の起算の月
                <input
                  type="month"
                  value={style.flexSettlementStartMonth ?? ""}
                  onChange={(event) =>
                    update({
                      flexSettlementStartMonth: optional(event.target.value),
                    })
                  }
                  {...fieldProps("flexSettlementStartMonth", {
                    hint: "flex-settlement-hint",
                  })}
                />
              </label>
            )}
            <p id="flex-settlement-hint" className="hint">
              1か月を超える時は、労使協定を労働基準監督署に届け出ます（労働基準法第32条の3第4項）。各月は週平均50時間を超えた時間を法定外にし、最後の月に清算期間の総枠を超えた残りを足します。
            </p>
          </fieldset>
        )}
        <label>
          始業（無ければ空）
          <input
            type="time"
            value={style.startTime ?? ""}
            onChange={(event) =>
              update({ startTime: optional(event.target.value) })
            }
            {...fieldProps("startTime")}
          />
        </label>
        <label>
          終業（無ければ空）
          <input
            type="time"
            value={style.endTime ?? ""}
            onChange={(event) =>
              update({ endTime: optional(event.target.value) })
            }
            {...fieldProps("endTime")}
          />
        </label>
        <label>
          休憩（分）
          <input
            type="number"
            min={0}
            value={style.breakMinutes ?? 0}
            onChange={(event) =>
              update({ breakMinutes: toNumber(event.target.value) })
            }
            {...fieldProps("breakMinutes", { hint: "minutes-hint" })}
          />
        </label>
        <ChangeNoteFields subject="勤務形態" note={note} onChange={setNote} />
        <div className="buttons">
          <button type="submit">勤務形態を保存する</button>
          <CancelButton
            dirty={JSON.stringify(style) !== JSON.stringify(initial)}
            onCancel={onCancel}
          />
        </div>
      </fieldset>
    </form>
  );
}

type PatternsProps = Readonly<{
  patterns: readonly ShiftPattern[];
  onChange: (patterns: readonly ShiftPattern[]) => void;
  fieldProps: ReturnType<typeof useFieldErrors>["fieldProps"];
  /** 所定労働時間の上限（時間）。シフトは8時間、1か月単位の変形は16時間、1年単位の変形は10時間。要件 B-02、B-07、B-08 */
  maxHours: number;
}>;

/** シフトの勤務パターンを足し、変え、外す。要件 B-02、受け入れ基準 AC-B05 */
export function PatternsEditor({
  patterns,
  onChange,
  fieldProps,
  maxHours,
}: PatternsProps) {
  const change = (index: number, patch: Partial<ShiftPattern>) =>
    onChange(
      patterns.map((pattern, i) =>
        i === index ? { ...pattern, ...patch } : pattern,
      ),
    );

  return (
    <fieldset>
      <legend>勤務パターン</legend>
      <p className="hint">
        終業が始業より前なら、翌日の終業とします（夜勤）。所定労働時間は、始業から終業までから休憩を引いた時間で、
        {maxHours}時間までです。
      </p>
      {patterns.map((pattern, index) => (
        <fieldset key={pattern.id}>
          <legend>{`勤務パターン ${pattern.id}`}</legend>
          <label>
            {`${pattern.id}の名前`}
            <input
              value={pattern.name}
              onChange={(event) => change(index, { name: event.target.value })}
              {...fieldProps(patternFieldOf(pattern.id, "name"))}
            />
          </label>
          <label>
            {`${pattern.id}の始業`}
            <input
              type="time"
              value={pattern.startTime}
              onChange={(event) =>
                change(index, { startTime: event.target.value })
              }
              {...fieldProps(patternFieldOf(pattern.id, "startTime"))}
            />
          </label>
          <label>
            {`${pattern.id}の終業`}
            <input
              type="time"
              value={pattern.endTime}
              onChange={(event) =>
                change(index, { endTime: event.target.value })
              }
              {...fieldProps(patternFieldOf(pattern.id, "endTime"))}
            />
          </label>
          <label>
            {`${pattern.id}の休憩（分）`}
            <input
              type="number"
              min={0}
              value={pattern.breakMinutes}
              onChange={(event) =>
                change(index, { breakMinutes: toNumber(event.target.value) })
              }
              {...fieldProps(patternFieldOf(pattern.id, "breakMinutes"))}
            />
          </label>
          <p>
            {pattern.startTime && pattern.endTime
              ? `所定労働時間：${patternScheduledMinutesOf(pattern)}分`
              : ""}
          </p>
          <button
            type="button"
            onClick={() => onChange(patterns.filter((_, i) => i !== index))}
          >
            {`${pattern.id}を外す`}
          </button>
        </fieldset>
      ))}
      <button
        type="button"
        onClick={() =>
          onChange([
            ...patterns,
            {
              id: nextPatternId(patterns),
              name: "",
              startTime: "09:00",
              endTime: "18:00",
              breakMinutes: 60,
            },
          ])
        }
      >
        勤務パターンを足す
      </button>
    </fieldset>
  );
}
