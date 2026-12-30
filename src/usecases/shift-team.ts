import { DayType } from "../domain/calendar";
import type { Employee } from "../domain/employee";
import { patternNightMinutesOf } from "../domain/minor-worker";
import {
  minutesOf,
  patternScheduledMinutesOf,
  type ShiftPattern,
} from "../domain/work-style";
import type { Dependencies } from "./dependencies";
import { shiftPlanWarningsOf } from "./shift-bulk";
import { isAssignableOn, shiftMonthOf } from "./shifts";
import { personalDayTypeFor } from "./substitute-holiday";

/**
 * 勤務パターンの時間帯。表の色を、名前ではなく働く時間で決める
 * 名前の付け方は会社ごとに違うが、深夜にかかるか、朝から早いか、昼から始まるかは、時刻で分かるため
 */
export type ShiftBand = "night" | "early" | "late" | "day";

export function shiftBandOf(pattern: ShiftPattern): ShiftBand {
  if (patternNightMinutesOf(pattern) > 0) return "night";
  const start = minutesOf(pattern.startTime);
  if (start < 8 * 60) return "early";
  return start >= 12 * 60 ? "late" : "day";
}

/**
 * 表のセルに出す短い名前。はじめの2文字にし、違う名前が同じ2文字になる時は1文字ずつ増やす
 * 4文字でも重なる時は、列が広がりすぎるのでそのまま出す（読み上げと見本には、全部の名前と時間を出す）
 */
export function shortPatternNamesOf(
  names: readonly string[],
): ReadonlyMap<string, string> {
  const unique = [...new Set(names)];
  const cut = (name: string, length: number) =>
    [...name].slice(0, length).join("");
  return new Map(
    unique.map((name) => {
      const length =
        [2, 3, 4].find((candidate) =>
          unique.every(
            (other) =>
              other === name || cut(other, candidate) !== cut(name, candidate),
          ),
        ) ?? 4;
      return [name, cut(name, length)];
    }),
  );
}

export type ShiftTeamDay = Readonly<{
  date: string;
  pattern: ShiftPattern | undefined;
  onCall: boolean;
  /** 出勤日でない日。割り当てが無い日の地を淡くする */
  holiday: boolean;
  /** 在籍していない日と、休業などの日。割り当てられない */
  assignable: boolean;
  warnings: readonly string[];
}>;

export type ShiftTeamRow = Readonly<{
  employee: Employee;
  styleName: string;
  scheduledMinutes: number;
  days: readonly ShiftTeamDay[];
}>;

/**
 * 全員のシフトの1か月の表。保存してある割り当てを、人ごとに日の順に並べる。要件 B-02、UC-12、AC-B44
 * 注意は、1人ずつ組む時（shiftPlanWarningsOf）と同じ決まりで出す
 */
export function shiftTeamRowsOf(
  dependencies: Dependencies,
  employees: readonly Employee[],
  month: string,
): readonly ShiftTeamRow[] {
  return employees.map((employee) => {
    const { style, patterns, days } = shiftMonthOf(
      dependencies,
      employee,
      month,
    );
    const patternIds = Object.fromEntries(
      days.map(({ date, patternId }) => [date, patternId]),
    );
    const warnings = shiftPlanWarningsOf(
      dependencies,
      employee,
      month,
      patternIds,
    );
    const dayTypeOf = personalDayTypeFor(dependencies, employee.id, [], {
      employee,
      assignedOf: (date) => (patternIds[date] ?? "") !== "",
    });
    const rowDays = days.map(({ date, patternId, onCall }) => ({
      date,
      pattern: patterns.find(({ id }) => id === patternId),
      onCall,
      holiday: dayTypeOf(date) !== DayType.workday,
      assignable: isAssignableOn(employee, date),
      warnings: warnings.get(date) ?? [],
    }));
    return {
      employee,
      styleName: style.name,
      scheduledMinutes: rowDays.reduce(
        (total, { pattern }) =>
          total + (pattern ? patternScheduledMinutesOf(pattern) : 0),
        0,
      ),
      days: rowDays,
    };
  });
}

/**
 * 日ごとの、勤務パターンを入れた人数。人の足りない日を探すため、表に出していない人も含めて、絞った全員で数える
 * 注意は調べないので、人数が多くても表の行より軽い
 */
export function shiftHeadcountsOf(
  dependencies: Dependencies,
  employees: readonly Employee[],
  month: string,
): readonly number[] {
  const counts: number[] = [];
  employees.forEach((employee) =>
    shiftMonthOf(dependencies, employee, month).days.forEach(
      ({ date, patternId }, index) => {
        const working = patternId !== "" && isAssignableOn(employee, date);
        counts[index] = (counts[index] ?? 0) + (working ? 1 : 0);
      },
    ),
  );
  return counts;
}
