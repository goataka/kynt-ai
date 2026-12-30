import { DayType } from "../domain/calendar";
import type { Employee, EmployeeId } from "../domain/employee";
import { patternNightMinutesOf } from "../domain/minor-worker";
import {
  minutesOf,
  patternScheduledMinutesOf,
  type ShiftPattern,
} from "../domain/work-style";
import type { Dependencies } from "./dependencies";
import { shiftPlanWarningsOf } from "./shift-bulk";
import { isClosedOn } from "./monthly-close";
import {
  isAssignableOn,
  saveShiftMonth,
  shiftClosedReasonOf,
  shiftFixedReasonOf,
  shiftMonthOf,
  ShiftRuleError,
} from "./shifts";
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

/** 1人の、保存していない変更。日付ごとに、選んだ勤務パターン（空の文字は「なし」）とオンコールの待機 */
export type ShiftEdit = Readonly<{
  patternIds: Readonly<Record<string, string>>;
  onCall: Readonly<Record<string, boolean>>;
}>;

export const noEdit: ShiftEdit = { patternIds: {}, onCall: {} };

/** 人ごとの、保存していない変更 */
export type ShiftEdits = Readonly<Record<EmployeeId, ShiftEdit>>;

export type ShiftTeamDay = Readonly<{
  date: string;
  pattern: ShiftPattern | undefined;
  onCall: boolean;
  /** 出勤日でない日。割り当てが無い日の地を淡くする */
  holiday: boolean;
  /** 在籍していない日と、休業などの日。割り当てられない */
  assignable: boolean;
  /** 保存していない変更がある日 */
  changed: boolean;
  /** この日は何も変えられない理由。締めた月、在籍していない日、休業などの日 */
  locked: string | undefined;
  warnings: readonly string[];
}>;

export type ShiftTeamRow = Readonly<{
  employee: Employee;
  styleName: string;
  scheduledMinutes: number;
  /** 選べる勤務パターン */
  patterns: readonly ShiftPattern[];
  /** 勤務パターンを変えられない理由。変形の期間が始まった、決める期限を過ぎた。待機だけは変えられる */
  fixed: string | undefined;
  days: readonly ShiftTeamDay[];
}>;

/** 保存した割り当てと待機に、保存していない変更を重ねる。保存した値と同じに戻した日は、変更に数えない */
function editedDaysOf(
  { days }: ReturnType<typeof shiftMonthOf>,
  edit: ShiftEdit | undefined,
) {
  return days.map(({ date, patternId, onCall }) => {
    const nextId = edit?.patternIds[date] ?? patternId;
    const nextOnCall = edit?.onCall[date] ?? onCall;
    return {
      date,
      patternId: nextId,
      onCall: nextOnCall,
      changed: nextId !== patternId || nextOnCall !== onCall,
    };
  });
}

/**
 * 保存してある値と違う日だけを残す。元の値に戻した日を控えに残すと、後からほかの人が保存した値を、戻した値で消してしまう。AC-B45
 */
export function changedPartOf(
  dependencies: Dependencies,
  employee: Employee,
  month: string,
  edit: ShiftEdit,
): ShiftEdit {
  const saved = new Map(
    shiftMonthOf(dependencies, employee, month).days.map((day) => [
      day.date,
      day,
    ]),
  );
  return {
    patternIds: Object.fromEntries(
      Object.entries(edit.patternIds).filter(
        ([date, patternId]) => saved.get(date)?.patternId !== patternId,
      ),
    ),
    onCall: Object.fromEntries(
      Object.entries(edit.onCall).filter(
        ([date, onCall]) => saved.get(date)?.onCall !== onCall,
      ),
    ),
  };
}

/** 保存していない変更のある日の数 */
export const changedDayCountOf = (
  dependencies: Dependencies,
  employee: Employee,
  month: string,
  edit: ShiftEdit | undefined,
) =>
  edit === undefined
    ? 0
    : editedDaysOf(shiftMonthOf(dependencies, employee, month), edit).filter(
        ({ changed }) => changed,
      ).length;

/**
 * 1人の1か月の行。保存してある割り当てに、保存していない変更を重ねて、日の順に並べる。要件 B-02、UC-12、AC-B44、AC-B45
 * 注意は、1人ずつ組む時（shiftPlanWarningsOf）と同じ決まりで出す
 */
export function shiftTeamRowOf(
  dependencies: Dependencies,
  employee: Employee,
  month: string,
  edit?: ShiftEdit,
): ShiftTeamRow {
  const current = shiftMonthOf(dependencies, employee, month);
  const { style, patterns } = current;
  const edited = editedDaysOf(current, edit);
  const patternIds = Object.fromEntries(
    edited.map(({ date, patternId }) => [date, patternId]),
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
  // 表に出す1か月は締めの期間と同じなので、締めたかは初日で分かる
  const closed = isClosedOn(dependencies, employee.id, current.period.first);
  const days = edited.map(({ date, patternId, onCall, changed }) => {
    const assignable = isAssignableOn(employee, date);
    return {
      date,
      pattern: patterns.find(({ id }) => id === patternId),
      onCall,
      holiday: dayTypeOf(date) !== DayType.workday,
      assignable,
      changed,
      locked: closed
        ? shiftClosedReasonOf(date)
        : assignable
          ? undefined
          : `${date}は、${employee.name}さんが在籍していないか、休業などの期間なので、シフトを割り当てられません。`,
      warnings: warnings.get(date) ?? [],
    };
  });
  return {
    employee,
    styleName: style.name,
    scheduledMinutes: days.reduce(
      (total, { pattern }) =>
        total + (pattern ? patternScheduledMinutesOf(pattern) : 0),
      0,
    ),
    patterns,
    fixed: shiftFixedReasonOf(dependencies, current),
    days,
  };
}

/**
 * 日ごとの、勤務パターンを入れた人数。人の足りない日を探すため、表に出していない人も含めて、絞った全員で数える
 * 注意は調べないので、人数が多くても表の行より軽い
 */
export function shiftHeadcountsOf(
  dependencies: Dependencies,
  employees: readonly Employee[],
  month: string,
  edits: ShiftEdits = {},
): readonly number[] {
  const counts: number[] = [];
  employees.forEach((employee) =>
    editedDaysOf(
      shiftMonthOf(dependencies, employee, month),
      edits[employee.id],
    ).forEach(({ date, patternId }, index) => {
      const working = patternId !== "" && isAssignableOn(employee, date);
      counts[index] = (counts[index] ?? 0) + (working ? 1 : 0);
    }),
  );
  return counts;
}

/**
 * 保存していない変更を、全員分まとめて保存する。要件 B-02、AC-B45
 * 決まりに合わない人（締めた月、変形の総枠など）は保存せずに理由を返し、ほかの人は保存する。1人の中では、全部の日を保存するか、1日も保存しないか
 */
export function saveShiftEdits(
  dependencies: Dependencies,
  actor: Employee,
  month: string,
  edits: ShiftEdits,
) {
  const saved: Readonly<{ employeeId: EmployeeId; days: number }>[] = [];
  const failed: Readonly<{ employeeId: EmployeeId; reason: string }>[] = [];
  Object.entries(edits).forEach(([employeeId, edit]) => {
    try {
      const days = saveShiftMonth(dependencies, actor, {
        employeeId,
        month,
        ...edit,
      });
      saved.push({ employeeId, days });
    } catch (error) {
      // 決まりに合わない時だけ、ほかの人を続ける。容量が足りないなどの誤りは、全員分を書く前に戻す
      if (!(error instanceof ShiftRuleError)) throw error;
      failed.push({ employeeId, reason: error.message });
    }
  });
  return { saved, failed };
}
