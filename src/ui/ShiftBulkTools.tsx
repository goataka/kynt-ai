import { useState } from "react";
import { weekdayOf } from "../domain/calendar";
import type { Employee } from "../domain/employee";
import { patternLabelOf } from "../domain/shift";
import type { ShiftPattern } from "../domain/work-style";
import { shiftBulkPreviewOf, type BulkTarget } from "../usecases/shift-bulk";
import { styleIdForDate } from "../usecases/shift-assignments";
import {
  isAssignableOn,
  saveShiftMonth,
  shiftEmployeesFor,
} from "../usecases/shifts";
import type { AppState } from "./useAppState";

const weekdayNames = ["日曜", "月曜", "火曜", "水曜", "木曜", "金曜", "土曜"];
/** 繰り返す日数の選択肢。2日から、4週の28日まで */
const cycleChoices = Array.from({ length: 27 }, (_, i) => i + 2);
/** 曜日のパターンの欄の「そのまま」。その曜日は今の割り当てを変えない */
const keep = "keep";

type Fill = Readonly<{
  next: Readonly<Record<string, string>>;
  changed: number;
  overwritten: number;
  skipped: number;
}>;

/**
 * シフトをまとめて入れる道具。曜日ごとのパターンで月に入れる、最初の n 日を残りの日に繰り返す、前の月の続きで繰り返す。要件 B-02、AC-B41、AC-B42
 * 入れる前に、変わる日の数と、入っている割り当てを変える日の数を示し、変える時は確かめる。保存はシフトを保存するボタンで行う
 * 在籍していない日と休業などの日には入れない（AC-B40）
 */
export function ShiftFillTools({
  employee,
  dates,
  patterns,
  current,
  previous,
  onApply,
}: Readonly<{
  employee: Employee;
  dates: readonly string[];
  patterns: readonly ShiftPattern[];
  current: Readonly<Record<string, string>>;
  /** 前の月の日ごとの勤務パターン。前の月と勤務形態が違う時は無い（D-067） */
  previous?: readonly string[] | undefined;
  onApply: (next: Readonly<Record<string, string>>) => void;
}>) {
  // 繰り返す日数。2交替の14日、介護の4日のように、曜日とずれる周期でも1日ずつ選ばずに済むようにする（新-78、AC-B42）
  const [cycle, setCycle] = useState(7);
  const tail = previous?.slice(-cycle) ?? [];
  const canContinue =
    previous !== undefined &&
    previous.length >= cycle &&
    tail.some((value) => value !== "");
  const [weekly, setWeekly] = useState<string[]>(() =>
    weekdayNames.map(() => keep),
  );
  const [fill, setFill] = useState<Fill>();
  const plan = (pick: (date: string, index: number) => string | undefined) => {
    const next = { ...current };
    let changed = 0;
    let overwritten = 0;
    let skipped = 0;
    dates.forEach((date, index) => {
      const value = pick(date, index);
      if (value === undefined || value === (current[date] ?? "")) return;
      if (value !== "" && !isAssignableOn(employee, date)) {
        skipped += 1;
        return;
      }
      next[date] = value;
      changed += 1;
      if ((current[date] ?? "") !== "") overwritten += 1;
    });
    const planned = { next, changed, overwritten, skipped };
    if (overwritten === 0) {
      onApply(next);
      setFill(undefined);
    } else {
      setFill(planned);
    }
    return planned;
  };
  const [result, setResult] = useState<string>();
  const report = ({ changed, skipped }: Fill) =>
    setResult(
      `${changed}日に入れました。${skipped > 0 ? `在籍していないか休業などの${skipped}日は入れていません。` : ""}まだ保存していません。`,
    );
  return (
    <details className="shift-tools">
      <summary>まとめて入れる</summary>
      <fieldset>
        <legend>曜日ごとの勤務パターン</legend>
        <div className="weekday-patterns">
          {weekdayNames.map((name, weekday) => (
            <label key={name}>
              {name}
              <select
                value={weekly[weekday]}
                onChange={(event) =>
                  setWeekly((list) =>
                    list.map((v, i) =>
                      i === weekday ? event.target.value : v,
                    ),
                  )
                }
              >
                <option value={keep}>そのまま</option>
                <option value="">なし</option>
                {patterns.map((pattern) => (
                  <option key={pattern.id} value={pattern.id}>
                    {patternLabelOf(pattern)}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
        <button
          type="button"
          onClick={() => {
            const planned = plan((date) => {
              const value = weekly[weekdayOf(date)];
              return value === keep ? undefined : value;
            });
            if (planned.overwritten === 0) report(planned);
          }}
        >
          曜日ごとのパターンをこの月に入れる
        </button>
      </fieldset>
      <fieldset>
        <legend>周期で繰り返す</legend>
        <label>
          繰り返す日数
          <select
            value={cycle}
            onChange={(event) => setCycle(Number(event.target.value))}
          >
            {cycleChoices.map((n) => (
              <option key={n} value={n}>
                {n}日
              </option>
            ))}
          </select>
        </label>
        <div className="buttons">
          {" "}
          <button
            type="button"
            onClick={() => {
              const planned = plan((_, index) =>
                index < cycle
                  ? undefined
                  : (current[dates[index % cycle] ?? ""] ?? ""),
              );
              if (planned.overwritten === 0) report(planned);
            }}
          >
            最初の{cycle}日を、残りの日に繰り返す
          </button>
          {canContinue && (
            <button
              type="button"
              onClick={() => {
                const planned = plan((_, index) => tail[index % cycle] ?? "");
                if (planned.overwritten === 0) report(planned);
              }}
            >
              前の月の終わりの{cycle}日の続きで、この月を繰り返す
            </button>
          )}
        </div>{" "}
      </fieldset>
      {fill && (
        <div role="alert">
          <p>
            {`${fill.changed}日が変わり、そのうち${fill.overwritten}日は入っている割り当てを変えます。`}
            {fill.skipped > 0 &&
              `在籍していないか休業などの${fill.skipped}日は入れません。`}
          </p>
          <div className="buttons">
            <button
              type="button"
              onClick={() => {
                onApply(fill.next);
                report(fill);
                setFill(undefined);
              }}
            >
              変えて入れる
            </button>
            <button type="button" onClick={() => setFill(undefined)}>
              やめる
            </button>
          </div>
        </div>
      )}
      {result && (
        <p className="hint" role="note" aria-label="まとめて入れた結果">
          {result}
        </p>
      )}
    </details>
  );
}

/**
 * 今の割り当てを、同じ勤務形態のほかの人にも保存する。要件 B-02、AC-B40
 * 入れる前に、人ごとに変わる日、入っている割り当てを変える日、入れない日、注意の出る日、入れられない理由を一覧で示す
 */
export function ShiftCopyToOthers({
  state,
  user,
  source,
  month,
  periodFirst,
  patternIds,
  dirty,
  onDone,
}: Readonly<{
  state: AppState;
  user: Employee;
  source: Employee;
  month: string;
  periodFirst: string;
  patternIds: Readonly<Record<string, string>>;
  /** 保存していない変更があるか。保存すると表が読み直されるので、先に保存してから入れる */
  dirty: boolean;
  onDone: (message: string) => void;
}>) {
  const sourceStyleId = styleIdForDate(state.dependencies, source, periodFirst);
  // 同じ勤務形態の人だけを出す。番号は勤務形態ごとなので、違う勤務形態に写すと別のパターンになる（D-067）
  const others = shiftEmployeesFor(state.dependencies, user, month).filter(
    (e) =>
      e.id !== source.id &&
      styleIdForDate(state.dependencies, e, periodFirst) === sourceStyleId,
  );
  const [chosen, setChosen] = useState<readonly string[]>([]);
  const [preview, setPreview] = useState<BulkTarget[]>();
  if (others.length === 0) return null;
  const toggle = (id: string, checked: boolean) => {
    setPreview(undefined);
    setChosen((list) =>
      checked ? [...list, id] : list.filter((other) => other !== id),
    );
  };
  const ready = (preview ?? []).filter(
    (target) => target.reason === undefined && target.changed > 0,
  );
  return (
    <details className="shift-tools">
      <summary>同じ割り当てをほかの人にも入れる</summary>
      <p className="hint">
        {`${source.name}さんの保存した割り当てを、勤務形態が同じ人（${others.length}人）にも保存します。表を変えた時は、先に「シフトを保存する」で保存してください。`}
      </p>
      <fieldset>
        <legend>入れる人</legend>
        {others.map((e) => (
          <label key={e.id}>
            <input
              type="checkbox"
              checked={chosen.includes(e.id)}
              onChange={(event) => toggle(e.id, event.target.checked)}
            />
            {`${e.id} ${e.name}`}
          </label>
        ))}
      </fieldset>
      <button
        type="button"
        disabled={chosen.length === 0 || dirty}
        onClick={() =>
          setPreview(
            shiftBulkPreviewOf(
              state.dependencies,
              user,
              source,
              month,
              patternIds,
              chosen,
            ),
          )
        }
      >
        入れる前に確かめる
      </button>
      {preview && (
        <>
          <ul aria-label="まとめて入れる前の確かめ">
            {preview.map((target) => (
              <li key={target.employee.id}>
                {`${target.employee.name}：`}
                {target.reason ??
                  `${target.changed}日が変わります（入っている割り当てを変える日${target.overwritten}日）。`}
                {target.skipped.length > 0 &&
                  `在籍していないか休業などの日（${target.skipped.join("、")}）は入れません。`}
                {target.warnings.size > 0 &&
                  `注意：${[...target.warnings.entries()]
                    .map(([date, list]) => `${date}（${list.join("、")}）`)
                    .join("、")}。`}
              </li>
            ))}
          </ul>
          <button
            type="button"
            disabled={ready.length === 0}
            onClick={() => {
              const saved: string[] = [];
              const failed: string[] = [];
              ready.forEach((target) => {
                const message = state.run(() => {
                  saveShiftMonth(state.dependencies, user, {
                    employeeId: target.employee.id,
                    month,
                    patternIds: target.patternIds,
                  });
                });
                (message === undefined ? saved : failed).push(
                  message === undefined
                    ? target.employee.name
                    : `${target.employee.name}（${message}）`,
                );
              });
              setPreview(undefined);
              setChosen([]);
              onDone(
                `${saved.length}人のシフトを保存しました。${failed.length > 0 ? `保存できなかった人：${failed.join("、")}` : ""}`,
              );
            }}
          >
            {`確かめた${ready.length}人に保存する`}
          </button>
        </>
      )}
    </details>
  );
}
