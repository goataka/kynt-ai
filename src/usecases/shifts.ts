import { onCallIdOf } from "../domain/on-call";
import { approverIdsFor } from "../domain/approval";
import { daysOf, closingPeriodOf, type Period } from "../domain/closing";
import { isMonthText, toBusinessDate } from "../domain/business-date";
import { addDays } from "../domain/calendar";
import { absenceOn } from "../domain/absence";
import {
  isEmployedOn,
  type Employee,
  type EmployeeId,
} from "../domain/employee";
import {
  shiftAssignmentIdOf,
  patternLabelOf,
  type ShiftAssignment,
} from "../domain/shift";
import {
  WorkStyleKind,
  patternScheduledMinutesOf,
  usesPatterns,
  type ShiftPattern,
} from "../domain/work-style";
import { periodFrameMinutesOf } from "../domain/time-calculation";
import {
  sectionFixDaysBefore,
  variablePeriodMonthsFor,
  yearlyScheduleProblemsOf,
} from "../domain/variable-yearly";
import { actorOf } from "./actor";
import { recordAudit } from "./audit";
import {
  ambiguousDatesOf,
  staleDatesOf,
  usableAssignmentsOf,
} from "./shift-assignments";
import type { Dependencies } from "./dependencies";
import { restsLosingWorkdayOf } from "./leave-on-holiday";
import { isClosedOn, reopenChangedMonths } from "./monthly-close";
import { workStyleOf } from "./timesheet";
import { addMonthsTo } from "../domain/overtime-agreement";

/**
 * シフトの割り当て。要件 B-02、受け入れ基準 AC-B05
 * 人事・労務、システム管理者と、その人の承認者（上長と代理承認者）が割り当てる
 * 休日は会社の暦で決める。割り当ての無い日は、勤務形態の所定で計算する
 */
export class ShiftRuleError extends Error {}

export function canAssignShiftsOf(
  actor: Employee,
  employee: Employee,
  employees: readonly Employee[],
  today: string,
) {
  return (
    actor.roles.includes("hr") ||
    actor.roles.includes("admin") ||
    approverIdsFor(employee.id, employees, today).includes(actor.id)
  );
}

/** シフトを割り当てられる人のうち、その月にシフトか変形労働時間制の勤務形態の人 */
export function shiftEmployeesFor(
  dependencies: Dependencies,
  actor: Employee,
  month: string,
) {
  const employees = dependencies.repositories.employees.list();
  const { first } = periodOf(dependencies, month);
  const today = toBusinessDate(dependencies.now());
  return employees.filter(
    (employee) =>
      canAssignShiftsOf(actor, employee, employees, today) &&
      usesPatterns(workStyleOf(dependencies, employee, first).kind),
  );
}

function periodOf(dependencies: Dependencies, month: string): Period {
  return closingPeriodOf(
    month,
    dependencies.repositories.settings.get().closingDay,
  );
}

const datesOf = (period: Period) =>
  Array.from({ length: daysOf(period) }, (_, i) => addDays(period.first, i));

/** その月の日ごとの割り当て。割り当ての無い日は空の文字 */
/**
 * 前の月の割り当て。前の月の終わりの続きから周期を繰り返す時に使う。要件 B-02、新-78、AC-B42
 * 前の月と勤務形態が違う人は、勤務パターンの番号が別の物を指すので返さない（D-067）
 */
export function previousShiftMonthOf(
  dependencies: Dependencies,
  employee: Employee,
  month: string,
): readonly string[] | undefined {
  const period = periodOf(dependencies, month);
  const before = periodOf(dependencies, addMonthsTo(month, -1));
  const style = workStyleOf(dependencies, employee, period.first);
  if (workStyleOf(dependencies, employee, before.first).id !== style.id)
    return undefined;
  const assigned = new Map(
    usableAssignmentsOf(dependencies, employee).map((a) => [
      a.date,
      a.patternId,
    ]),
  );
  return datesOf(before).map((date) => assigned.get(date) ?? "");
}

export function shiftMonthOf(
  dependencies: Dependencies,
  employee: Employee,
  month: string,
) {
  const period = periodOf(dependencies, month);
  // 勤務形態の変更は締めの期間の初日からなので、期間の初日の勤務形態を使う
  const style = workStyleOf(dependencies, employee, period.first);
  const assigned = new Map(
    usableAssignmentsOf(dependencies, employee).map((a) => [
      a.date,
      a.patternId,
    ]),
  );
  const onCall = new Set(
    dependencies.repositories.onCallDuties
      .listByEmployee(employee.id)
      .map(({ date }) => date),
  );
  // onCall：オンコールの待機の日か。要件 B-11、AC-B38
  const days = datesOf(period).map((date) => ({
    date,
    patternId: assigned.get(date) ?? "",
    onCall: onCall.has(date),
  }));
  const patterns = style.patterns ?? [];
  const yearly =
    style.kind === WorkStyleKind.variableYearly
      ? yearlyScheduleOf(dependencies, employee, month, patterns, assigned)
      : undefined;
  return {
    period,
    style,
    patterns,
    days,
    // 前の勤務形態で割り当てたので使っていない日と、勤務形態を残す前の割り当てで確かめが要る日（D-067）
    staleDates: staleDatesOf(dependencies, employee).filter(
      (date) => period.first <= date && date <= period.last,
    ),
    ambiguousDates: ambiguousDatesOf(dependencies, employee).filter(
      (date) => period.first <= date && date <= period.last,
    ),
    variable:
      style.kind === WorkStyleKind.variableMonthly
        ? {
            whole: period,
            frameMinutes: periodFrameMinutesOf(daysOf(period)),
            /** この月の外の日の所定の合計。1か月単位は0 */
            otherMinutes: 0,
            scheduledMinutes: scheduledTotalOf(
              days.map(({ patternId }) => patternId),
              patterns,
            ),
            yearly: undefined,
          }
        : yearly && {
            whole: yearly.whole,
            frameMinutes: periodFrameMinutesOf(daysOf(yearly.whole)),
            otherMinutes: yearly.otherMinutes,
            scheduledMinutes:
              yearly.otherMinutes +
              scheduledTotalOf(
                days.map(({ patternId }) => patternId),
                patterns,
              ),
            yearly,
          },
  };
}

/**
 * 1年単位の変形の、この月を含む対象期間と、ほかの月の割り当て。要件 B-08
 * 最初の月は対象期間が始まる前の日まで、2か月目からはその月の初日の30日前まで割り当てを変えられる（第32条の4第2項）
 */
function yearlyScheduleOf(
  dependencies: Dependencies,
  employee: Employee,
  month: string,
  patterns: readonly ShiftPattern[],
  assigned: ReadonlyMap<string, string>,
) {
  const style = workStyleOf(
    dependencies,
    employee,
    periodOf(dependencies, month).first,
  );
  const months = variablePeriodMonthsFor(style, month);
  const periods = months.map((m) => periodOf(dependencies, m));
  const index = months.indexOf(month);
  const whole = {
    first: periods[0]?.first ?? "",
    last: periods.at(-1)?.last ?? "",
  };
  const current = periods[index] ?? whole;
  const otherMinutes = scheduledTotalOf(
    [...assigned]
      .filter(
        ([date]) =>
          date >= whole.first &&
          date <= whole.last &&
          (date < current.first || date > current.last),
      )
      .map(([, patternId]) => patternId),
    patterns,
  );
  // 割り当てを変えられる最後の日
  const deadline = addDays(
    current.first,
    index <= 0 ? -1 : -sectionFixDaysBefore,
  );
  return { months, index, whole, deadline, otherMinutes };
}

/** 割り当てた勤務パターンの所定の合計。割り当ての無い日は0 */
function scheduledTotalOf(
  patternIds: readonly string[],
  patterns: readonly ShiftPattern[],
) {
  return patternIds.reduce((total, patternId) => {
    const pattern = patterns.find(({ id }) => id === patternId);
    return total + (pattern ? patternScheduledMinutesOf(pattern) : 0);
  }, 0);
}

export type ShiftMonthInput = Readonly<{
  employeeId: EmployeeId;
  month: string;
  /** 日付と勤務パターンの番号。空の文字は割り当てを外す */
  patternIds: Readonly<Record<string, string>>;
  /** 日付と、オンコールの待機の日か。無い日は今のまま。要件 B-11、AC-B38 */
  onCall?: Readonly<Record<string, boolean>>;
}>;

/** 1か月単位の変形で、変形期間が始まったので割り当てを変えられない時の理由 */
const variableFixedReasonOf = (dependencies: Dependencies, period: Period) =>
  toBusinessDate(dependencies.now()) >= period.first
    ? `変形期間（${period.first}から${period.last}）が始まったので、この期間の割り当ては変えられません（労働基準法第32条の2）。`
    : undefined;

type YearlySchedule = Readonly<{
  months: readonly string[];
  index: number;
  whole: Period;
  deadline: string;
}>;

/** 1年単位の変形で、決める期限を過ぎたので割り当てを変えられない時の理由 */
const yearlyFixedReasonOf = (
  dependencies: Dependencies,
  yearly: YearlySchedule,
) => {
  if (toBusinessDate(dependencies.now()) <= yearly.deadline) return undefined;
  return yearly.index <= 0
    ? `対象期間（${yearly.whole.first}から${yearly.whole.last}）が始まったので、最初の月の割り当ては変えられません（労働基準法第32条の4）。`
    : `この月の労働日と時間は、月の初日の30日前（${yearly.deadline}）までに決めます。決めた後は変えられません（労働基準法第32条の4第2項）。`;
};

/**
 * その月の勤務パターンを変えられない時の理由。変えられる時は undefined。オンコールの待機は変えられる
 * 全員の表（AC-B45）で、選ぶ前に示すために使う。保存する時の確かめ（planShiftMonth）と同じ文にする
 */
export function shiftFixedReasonOf(
  dependencies: Dependencies,
  { period, variable }: ReturnType<typeof shiftMonthOf>,
): string | undefined {
  if (variable?.yearly)
    return yearlyFixedReasonOf(dependencies, variable.yearly);
  return variable && variableFixedReasonOf(dependencies, period);
}

/** 締めた月に入る日を変えようとした時の理由。要件 G-02 */
export const shiftClosedReasonOf = (date: string) =>
  `${date}は締めた月に入るので、シフトを変えられません。締めの解除は、人事・労務かシステム管理者が締めと出力のタブで行います。`;

/**
 * 1か月単位の変形の割り当てを確かめる。要件 B-07
 * 変形期間（締めの期間）が始まった後は、その期間の割り当てを変えられない（昭63.1.1 基発1号）
 * 所定の合計が総枠を超える割り当ては保存しない（第32条の2）
 */
function variableProblemOf(
  dependencies: Dependencies,
  period: Period,
  variable: Readonly<{ frameMinutes: number }>,
  scheduledAfter: () => number,
) {
  const fixed = variableFixedReasonOf(dependencies, period);
  if (fixed !== undefined) throw new ShiftRuleError(fixed);
  const total = scheduledAfter();
  if (total > variable.frameMinutes) {
    throw new ShiftRuleError(
      `所定の合計${hoursOf(total)}が、総枠の${hoursOf(variable.frameMinutes)}を超えます（労働基準法第32条の2）。`,
    );
  }
}

/**
 * 1年単位の変形の割り当てを確かめる。要件 B-08、受け入れ基準 AC-B33、AC-B34
 * 決める期限を過ぎた月は変えられない。対象期間の所定が法令の限度に収まらない割り当ては保存しない
 */
function yearlyProblemOf(
  dependencies: Dependencies,
  yearly: YearlySchedule,
  scheduledDays: () => readonly { date: string; scheduledMinutes: number }[],
) {
  const fixed = yearlyFixedReasonOf(dependencies, yearly);
  if (fixed !== undefined) throw new ShiftRuleError(fixed);
  const problems = yearlyScheduleProblemsOf(
    yearly.whole,
    yearly.months.length,
    scheduledDays(),
    periodFrameMinutesOf,
  );
  if (problems.length > 0) throw new ShiftRuleError(problems.join(""));
}

const hoursOf = (minutes: number) =>
  `${Math.floor(minutes / 60)}時間${minutes % 60}分`;

/** 変えた後の、その人の割り当ての全部。保存（saveShiftMonth）と同じ形にする */
function assignmentsAfter(
  dependencies: Dependencies,
  employee: Employee,
  workStyleId: string,
  changes: readonly Readonly<{ date: string; after: string }>[],
): ShiftAssignment[] {
  const changed = new Set(changes.map(({ date }) => date));
  return [
    ...dependencies.repositories.shiftAssignments
      .listByEmployee(employee.id)
      .filter(({ date }) => !changed.has(date)),
    ...changes
      .filter(({ after }) => after !== "")
      .map(({ date, after }) => ({
        id: shiftAssignmentIdOf(employee.id, date),
        employeeId: employee.id,
        date,
        patternId: after,
        workStyleId,
      })),
  ];
}

/**
 * その月のシフトの変更を、保存せずに確かめる。保存（saveShiftMonth）と、まとめて入れる前の確かめ（shiftBulkPreviewOf）で同じ確かめを使う
 * 締めた月、在籍していない日と休業などの日、承認された休みの日、変形の総枠と期限を確かめ、変わる日を返す。要件 G-02、AC-B40、AC-B46
 */
export function planShiftMonth(
  dependencies: Dependencies,
  given: Employee,
  input: ShiftMonthInput,
) {
  const actor = actorOf(dependencies, given.id, "シフトを割り当て");
  const { employees } = dependencies.repositories;
  const employee = employees.list().find(({ id }) => id === input.employeeId);
  if (!employee) throw new ShiftRuleError("その従業員はいません。");
  // 無い月を受け付けない。不具合 D-052
  if (!isMonthText(input.month)) {
    throw new ShiftRuleError("月は、年-月の正しい月で入れてください。");
  }
  if (
    !canAssignShiftsOf(
      actor,
      employee,
      employees.list(),
      toBusinessDate(dependencies.now()),
    )
  ) {
    throw new ShiftRuleError(
      "シフトを割り当てられるのは、人事・労務、システム管理者と、その人の上長と代理承認者です。",
    );
  }
  const current = shiftMonthOf(dependencies, employee, input.month);
  if (!usesPatterns(current.style.kind)) {
    throw new ShiftRuleError(
      `${employee.name}さんのこの月の勤務形態は、シフトでも変形労働時間制でもありません。`,
    );
  }
  const changes = current.days
    .map(({ date, patternId }) => ({
      date,
      before: patternId,
      after: input.patternIds[date] ?? patternId,
    }))
    .filter(({ before, after }) => before !== after);
  const onCallChanges = current.days
    .map(({ date, onCall }) => ({
      date,
      after: input.onCall?.[date] ?? onCall,
      before: onCall,
    }))
    .filter(({ before, after }) => before !== after);
  const patternOf = (patternId: string) =>
    current.patterns.find(({ id }) => id === patternId);
  const labelOf = (patternId: string) => {
    const pattern = patternOf(patternId);
    if (patternId === "" || !pattern)
      return patternId === "" ? "なし" : patternId;
    return patternLabelOf(pattern);
  };
  const unknown = changes.find(
    ({ after }) => after !== "" && !patternOf(after),
  );
  if (unknown) {
    throw new ShiftRuleError(`勤務パターン ${unknown.after} はありません。`);
  }
  // 在籍していない日（入社の前、退職の後）と、休業や休職などの期間の日には割り当てない（AC-B40）
  const unavailable = changes.filter(
    ({ date, after }) => after !== "" && !isAssignableOn(employee, date),
  );
  if (unavailable.length > 0) {
    throw new ShiftRuleError(
      `${unavailable.map(({ date }) => date).join("、")}は、${employee.name}さんが在籍していないか、休業などの期間なので、勤務パターンを割り当てられません。`,
    );
  }
  const closed = [...changes, ...onCallChanges].find(({ date }) =>
    isClosedOn(dependencies, employee.id, date),
  );
  if (closed) {
    throw new ShiftRuleError(shiftClosedReasonOf(closed.date));
  }
  const losing =
    changes.length === 0
      ? []
      : restsLosingWorkdayOf(
          dependencies,
          employee,
          new Set(
            current.days
              .map(({ date }) => date)
              .filter((date) => isAssignableOn(employee, date)),
          ),
          assignmentsAfter(dependencies, employee, current.style.id, changes),
        );
  if (losing.length > 0) {
    throw new ShiftRuleError(
      `${losing.map(({ date, label }) => `${date}（${label}）`).join("、")}は、${employee.name}さんの承認された休みの日です。その日に勤務パターンを割り当ててください。割り当てが無いと休日になり、休まないのに休暇の残りが減ります（労働基準法第39条）。`,
    );
  }
  const yearly = current.variable?.yearly;
  if (yearly && changes.length > 0) {
    yearlyProblemOf(dependencies, yearly, () =>
      [
        ...usableAssignmentsOf(dependencies, employee)
          .filter(({ date }) => !current.days.some((d) => d.date === date))
          .map(({ date, patternId }) => ({ date, patternId })),
        ...current.days.map(({ date, patternId }) => ({
          date,
          patternId: input.patternIds[date] ?? patternId,
        })),
      ].map(({ date, patternId }) => {
        const pattern = patternOf(patternId);
        return {
          date,
          scheduledMinutes: pattern ? patternScheduledMinutesOf(pattern) : 0,
        };
      }),
    );
  } else if (current.variable && changes.length > 0) {
    variableProblemOf(dependencies, current.period, current.variable, () =>
      scheduledTotalOf(
        current.days.map(
          ({ date, patternId }) => input.patternIds[date] ?? patternId,
        ),
        current.patterns,
      ),
    );
  }
  return { actor, employee, current, changes, onCallChanges, labelOf };
}

/**
 * その月のシフトを保存する。変えた日だけを監査ログに残す
 * 締めた月は変えられない。要件 G-02
 */
export function saveShiftMonth(
  dependencies: Dependencies,
  given: Employee,
  input: ShiftMonthInput,
) {
  const { actor, employee, current, changes, onCallChanges, labelOf } =
    planShiftMonth(dependencies, given, input);
  const { shiftAssignments } = dependencies.repositories;
  changes.forEach(({ date, before, after }) => {
    const id = shiftAssignmentIdOf(employee.id, date);
    if (after === "") {
      shiftAssignments.remove(id);
    } else {
      shiftAssignments.save({
        id,
        employeeId: employee.id,
        date,
        patternId: after,
        workStyleId: current.style.id,
      });
    }
    recordAudit(dependencies, {
      actorId: actor.id,
      action: "shift.assign",
      targetId: employee.id,
      detail: date,
      before: labelOf(before),
      after: labelOf(after),
    });
  });
  onCallChanges.forEach(({ date, after }) => {
    const id = onCallIdOf(employee.id, date);
    if (after) {
      dependencies.repositories.onCallDuties.save({
        id,
        employeeId: employee.id,
        date,
      });
    } else {
      dependencies.repositories.onCallDuties.remove(id);
    }
    recordAudit(dependencies, {
      actorId: actor.id,
      action: "onCall.set",
      targetId: employee.id,
      detail: date,
      before: after ? "なし" : "オンコールの待機",
      after: after ? "オンコールの待機" : "なし",
    });
  });
  const dates = [
    ...new Set([...changes, ...onCallChanges].map(({ date }) => date)),
  ];
  reopenChangedMonths(dependencies, actor.id, employee.id, dates);
  return dates.length;
}

/** その日に勤務パターンを割り当てられるか。在籍していて、休業や休職などの期間でない日（AC-B40） */
export const isAssignableOn = (employee: Employee, date: string) =>
  isEmployedOn(employee, date) &&
  absenceOn(employee.absencePeriods, date) === undefined;
