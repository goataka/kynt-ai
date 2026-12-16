import { useRef, useState } from "react";
import { toBusinessDate, toBusinessTime } from "../domain/business-date";
import type { Employee } from "../domain/employee";
import {
  PunchKind,
  punchKindLabels,
  WorkLocation,
  workLocationLabels,
} from "../domain/punch";
import { allowedNextKinds } from "../domain/punch-sequence";
import { effectivePunchesOf } from "../usecases/attendance";
import { recordPunch } from "../usecases/punch";
import type { AppState } from "./useAppState";

type Props = Readonly<{
  state: AppState;
  user: Employee;
  onError: (message: string | undefined) => void;
}>;

export function PunchPanel({ state, user, onError }: Props) {
  const [location, setLocation] = useState<WorkLocation>(WorkLocation.office);
  const punches = effectivePunchesOf(state.dependencies, user.id);
  const today = toBusinessDate(state.dependencies.now());
  const allowed = allowedNextKinds(punches, today);
  const todays = punches.filter((p) => toBusinessDate(p.punchedAt) === today);

  const todaysHeading = useRef<HTMLHeadingElement>(null);

  const punch = (kind: PunchKind) => {
    const error = state.run(() =>
      recordPunch(state.dependencies, {
        employeeId: user.id,
        kind,
        location,
      }),
    );
    onError(error);
    // 押したボタンは押せなくなり、キーボードと読み上げの位置が消える。今日の打刻の見出しへ移す
    if (error === undefined) todaysHeading.current?.focus();
  };

  return (
    <section aria-labelledby="punch-heading">
      <h2 id="punch-heading">打刻</h2>
      <label>
        働く場所
        <select
          value={location}
          onChange={(event) => setLocation(event.target.value as WorkLocation)}
        >
          {Object.values(WorkLocation).map((value) => (
            <option key={value} value={value}>
              {workLocationLabels[value]}
            </option>
          ))}
        </select>
      </label>
      <div className="buttons punch-buttons">
        {Object.values(PunchKind).map((kind) => (
          <button
            key={kind}
            type="button"
            className="primary"
            disabled={!allowed.includes(kind)}
            onClick={() => punch(kind)}
          >
            {punchKindLabels[kind]}
          </button>
        ))}
      </div>
      <p className="hint">
        押し間違えた時は、元の打刻を残したまま、申請のタブの「打刻修正」で直します。
      </p>
      <h3 ref={todaysHeading} tabIndex={-1}>
        今日の打刻
      </h3>
      {todays.length === 0 && <p>今日はまだ打刻していません。</p>}
      <ul aria-label="今日の打刻" aria-live="polite">
        {todays.map((p) => (
          <li key={p.id}>
            {toBusinessTime(p.punchedAt)} {punchKindLabels[p.kind]}（
            {workLocationLabels[p.location]}）
          </li>
        ))}
      </ul>
    </section>
  );
}
