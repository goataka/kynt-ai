import { useState, type FormEvent } from "react";
import type { Employee } from "../domain/employee";
import {
  WorkStyleKind,
  workStyleKindLabels,
  type WorkStyle,
} from "../domain/work-style";
import { canManageWorkStyles, saveWorkStyle } from "../usecases/work-styles";
import type { AppState } from "./useAppState";

type Props = Readonly<{
  state: AppState;
  user: Employee;
  onError: (message: string | undefined) => void;
}>;

/** 勤務形態の管理を見られる人。要件 B-01 から B-06、画面 S-14 */
export const canSeeWorkStyles = canManageWorkStyles;

const blank: WorkStyle = {
  id: "",
  name: "",
  kind: WorkStyleKind.fixed,
  scheduledMinutes: 480,
  deemedMinutes: 0,
};

export function WorkStylesPanel({ state, user, onError }: Props) {
  const styles = state.dependencies.repositories.workStyles.list();
  const [editing, setEditing] = useState<{
    style: WorkStyle;
    isNew: boolean;
  }>();
  const [status, setStatus] = useState<string>();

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
      {status && <p role="status">{status}</p>}
      {editing && (
        <WorkStyleForm
          key={editing.style.id || "new"}
          initial={editing.style}
          isNew={editing.isNew}
          onCancel={() => setEditing(undefined)}
          onSave={(style) => {
            const message = state.run(() =>
              saveWorkStyle(state.dependencies, user, style),
            );
            onError(message);
            if (message === undefined) {
              setEditing(undefined);
              setStatus(`${style.id} ${style.name}を保存しました。`);
            }
          }}
        />
      )}
      <div className="table-scroll">
        <table>
          <caption>勤務形態の一覧</caption>
          <thead>
            <tr>
              <th>番号</th>
              <th>名前</th>
              <th>種類</th>
              <th>所定（分）</th>
              <th>みなし（分）</th>
              <th>始業と終業</th>
              <th>変更</th>
            </tr>
          </thead>
          <tbody>
            {styles.map((style) => (
              <tr key={style.id}>
                <td>{style.id}</td>
                <td>{style.name}</td>
                <td>{workStyleKindLabels[style.kind]}</td>
                <td>{style.scheduledMinutes}</td>
                <td>
                  {style.kind === WorkStyleKind.discretionary
                    ? style.deemedMinutes
                    : ""}
                </td>
                <td>
                  {style.startTime && style.endTime
                    ? `${style.startTime}から${style.endTime}、休憩${style.breakMinutes ?? 0}分`
                    : ""}
                </td>
                <td>
                  <button
                    type="button"
                    onClick={() => {
                      setStatus(undefined);
                      setEditing({ style, isNew: false });
                    }}
                  >
                    {style.id}を変える
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint">
        従業員の勤務形態を変える時は、従業員のタブで適用日を付けて足します。締めた月の計算は変わりません。
      </p>
    </section>
  );
}

type FormProps = Readonly<{
  initial: WorkStyle;
  isNew: boolean;
  onCancel: () => void;
  onSave: (style: WorkStyle) => void;
}>;

const toNumber = (value: string) => (value === "" ? 0 : Number(value));
const optional = (value: string) => (value === "" ? undefined : value);

function WorkStyleForm({ initial, isNew, onCancel, onSave }: FormProps) {
  const [style, setStyle] = useState(initial);
  const update = (change: Partial<WorkStyle>) =>
    setStyle((current) => ({ ...current, ...change }));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSave({ ...style, id: style.id.trim() });
  };

  return (
    <form onSubmit={submit}>
      <fieldset>
        <legend>{isNew ? "新しい勤務形態" : `${initial.id}を変える`}</legend>
        <label>
          勤務形態の番号
          <input
            value={style.id}
            disabled={!isNew}
            onChange={(event) => update({ id: event.target.value })}
          />
        </label>
        <label>
          勤務形態の名前
          <input
            value={style.name}
            onChange={(event) => update({ name: event.target.value })}
          />
        </label>
        <label>
          種類
          <select
            value={style.kind}
            onChange={(event) =>
              update({ kind: event.target.value as WorkStyleKind })
            }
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
          />
        </label>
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
            />
          </label>
        )}
        <label>
          始業（無ければ空）
          <input
            type="time"
            value={style.startTime ?? ""}
            onChange={(event) =>
              update({ startTime: optional(event.target.value) })
            }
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
          />
        </label>
        <div className="buttons">
          <button type="submit">勤務形態を保存する</button>
          <button type="button" onClick={onCancel}>
            やめる
          </button>
        </div>
      </fieldset>
    </form>
  );
}
