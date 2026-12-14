import { workStyleIdOn, type Employee } from "../domain/employee";
import {
  flexSettlementMonthsFor,
  flexSettlementMonthsOf,
  type FlexSettlement,
} from "../domain/flex-settlement";
import {
  calculateMonth,
  flexWorkedMinutesOf,
  variableCountedMinutesOf,
  type VariablePeriod,
} from "../domain/time-calculation";
import { variablePeriodMonthsFor } from "../domain/variable-yearly";
import { groupByWorkDate } from "../domain/work-time";
import {
  WorkStyleKind,
  isVariableKind,
  usesPatterns,
  type WorkStyle,
} from "../domain/work-style";
import { styleWithPattern, variableDayTypeOf } from "../domain/shift";
import {
  closingPeriodOf,
  daysOf,
  isWithin,
  type Period,
} from "../domain/closing";
import { effectivePunchesOf, punchHistoryOf } from "./attendance";
import { takenLeavesOf } from "./leave";
import type { Dependencies } from "./dependencies";
import { personalDayTypeFor } from "./substitute-holiday";

/** 勤務形態が見つからない時（読み込んだデータの欠けなど）は、9時から18時の固定時間として計算する */
export const fallbackWorkStyle: WorkStyle = {
  id: "fallback",
  name: "固定時間（既定）",
  kind: WorkStyleKind.fixed,
  scheduledMinutes: 8 * 60,
  deemedMinutes: 0,
};

/** その日に使う勤務形態。要件 B-09 */
export function workStyleOf(
  dependencies: Dependencies,
  employee: Employee,
  date: string,
) {
  const id = workStyleIdOn(employee, date);
  return (
    dependencies.repositories.workStyles
      .list()
      .find((style) => style.id === id) ?? fallbackWorkStyle
  );
}

/** シフトと1か月単位の変形の人の、その日に割り当てた勤務パターン。要件 B-02、B-07 */
export function shiftPatternOn(
  dependencies: Dependencies,
  employee: Employee,
  style: WorkStyle,
  date: string,
) {
  if (!usesPatterns(style.kind)) return undefined;
  const assignment = dependencies.repositories.shiftAssignments
    .listByEmployee(employee.id)
    .find((a) => a.date === date);
  return style.patterns?.find(({ id }) => id === assignment?.patternId);
}

/** 1か月単位の変形の、勤務パターンを割り当てていない日の勤務形態。所定は0 */
const unassignedVariableStyle = (style: WorkStyle): WorkStyle => ({
  ...style,
  scheduledMinutes: 0,
  startTime: undefined,
  endTime: undefined,
  breakMinutes: undefined,
});

/**
 * その月の時間を計算する。清算期間が1か月を超えるフレックスは flexSettlement で、
 * 1年単位の変形は variablePeriod で、前の月までの実績を渡す
 */
function calculateTimesheet(
  dependencies: Dependencies,
  employee: Employee,
  month: string,
  flexSettlement: FlexSettlement | undefined,
  variablePeriod?: VariablePeriod,
) {
  const { closingDay } = dependencies.repositories.settings.get();
  const period = closingPeriodOf(month, closingDay);
  // 勤務形態の変更は締めの期間の初日からなので、期間の初日の勤務形態で計算する
  const style = workStyleOf(dependencies, employee, period.first);
  const patternOn = (date: string) =>
    shiftPatternOn(dependencies, employee, style, date);
  const styleOn = (date: string) => {
    const pattern = patternOn(date);
    // 変形労働時間制は、割り当ての無い日の所定を0にする。要件 B-07、B-08
    if (!pattern && isVariableKind(style.kind)) {
      return unassignedVariableStyle(style);
    }
    return styleWithPattern(style, pattern);
  };
  // 振替のある人は、会社の暦に承認された振替を重ねる。要件 D-09
  const calendarDayTypeOf = personalDayTypeFor(dependencies, employee.id);
  const punchesByDate = groupByWorkDate(
    effectivePunchesOf(dependencies, employee.id),
  );
  const result = calculateMonth({
    month,
    period,
    style,
    styleOn,
    flexSettlement,
    variablePeriod,
    dayTypeOf: isVariableKind(style.kind)
      ? variableDayTypeOf(
          calendarDayTypeOf,
          (date) => patternOn(date) !== undefined,
        )
      : calendarDayTypeOf,
    punchesOf: (date) => punchesByDate.get(date) ?? [],
    now: dependencies.now().toISOString(),
  });
  return { style, styleOn, patternOn, period, result, punchesByDate };
}

/** 在籍した日だけに切った期間。在籍した日が無ければ undefined */
function employedPartOf(period: Period, employee: Employee) {
  const first =
    employee.hireDate > period.first ? employee.hireDate : period.first;
  const retire = employee.retireDate;
  const last =
    retire !== undefined && retire < period.last ? retire : period.last;
  return first <= last ? { first, last } : undefined;
}

/**
 * 清算期間が1か月を超えるフレックスの、この月の位置と前の月までの実績。1か月の人は undefined
 * 途中で入社や退職をした人は、在籍した期間で清算し、退職した月を最後の月とする（第32条の3の2）。要件 B-08、AC-B25
 */
function flexSettlementFor(
  dependencies: Dependencies,
  employee: Employee,
  style: WorkStyle,
  month: string,
) {
  if (flexSettlementMonthsOf(style) <= 1) return undefined;
  const { closingDay } = dependencies.repositories.settings.get();
  const months = flexSettlementMonthsFor(style, month);
  const periods = months.map((m) => closingPeriodOf(m, closingDay));
  const index = months.indexOf(month);
  const whole = {
    first: periods[0]?.first ?? "",
    last: periods.at(-1)?.last ?? "",
  };
  const employed = employedPartOf(whole, employee);
  const retireDate = employee.retireDate;
  const current = periods[index];
  const retiresThisMonth =
    retireDate !== undefined &&
    current !== undefined &&
    isWithin(retireDate, current);
  const priors = months.slice(0, index).map(
    (prior) =>
      calculateTimesheet(dependencies, employee, prior, {
        isLast: false,
        periodDays: 0,
        priorWorkedMinutes: 0,
        priorExcessMinutes: 0,
      }).result,
  );
  const settlement: FlexSettlement = {
    isLast: index === months.length - 1 || retiresThisMonth,
    periodDays: employed ? daysOf(employed) : 0,
    priorWorkedMinutes: priors.reduce(
      (total, r) => total + flexWorkedMinutesOf(r.days),
      0,
    ),
    priorExcessMinutes: priors.reduce(
      (total, r) => total + r.legalOvertimeMinutes,
      0,
    ),
  };
  return { months, index, settlement };
}

/**
 * 1年単位の変形の、この月の対象期間と前の月までの実績。1年単位の変形でなければ undefined
 * 途中で入社や退職をした人は、在籍した期間を対象期間とし、退職した月を最後の月とする（第32条の4の2）。要件 B-08、AC-B30
 */
function variablePeriodFor(
  dependencies: Dependencies,
  employee: Employee,
  style: WorkStyle,
  month: string,
) {
  if (style.kind !== WorkStyleKind.variableYearly) return undefined;
  const { closingDay } = dependencies.repositories.settings.get();
  const months = variablePeriodMonthsFor(style, month);
  if (months.length <= 1) return undefined;
  const periods = months.map((m) => closingPeriodOf(m, closingDay));
  const index = months.indexOf(month);
  const whole = {
    first: periods[0]?.first ?? "",
    last: periods.at(-1)?.last ?? "",
  };
  const employed = employedPartOf(whole, employee) ?? whole;
  const retireDate = employee.retireDate;
  const current = periods[index];
  const retiresThisMonth =
    retireDate !== undefined &&
    current !== undefined &&
    isWithin(retireDate, current);
  const prior: VariablePeriod = {
    ...employed,
    isLast: false,
    priorCountedMinutes: 0,
  };
  const priorCountedMinutes = months
    .slice(0, index)
    .reduce(
      (total, priorMonth) =>
        total +
        variableCountedMinutesOf(
          calculateTimesheet(
            dependencies,
            employee,
            priorMonth,
            undefined,
            prior,
          ).result.days,
        ),
      0,
    );
  const variablePeriod: VariablePeriod = {
    ...employed,
    isLast: index === months.length - 1 || retiresThisMonth,
    priorCountedMinutes,
  };
  return { months, index, whole, variablePeriod };
}

/** その月の分の勤務表。締め日の設定で期間を決める。承認された打刻修正を反映して計算する。承認された休暇も返す */
export function monthlyTimesheetOf(
  dependencies: Dependencies,
  employee: Employee,
  month: string,
) {
  const { closingDay } = dependencies.repositories.settings.get();
  const first = closingPeriodOf(month, closingDay).first;
  const flex = flexSettlementFor(
    dependencies,
    employee,
    workStyleOf(dependencies, employee, first),
    month,
  );
  const variable = variablePeriodFor(
    dependencies,
    employee,
    workStyleOf(dependencies, employee, first),
    month,
  );
  const { style, styleOn, patternOn, period, result, punchesByDate } =
    calculateTimesheet(
      dependencies,
      employee,
      month,
      flex?.settlement,
      variable?.variablePeriod,
    );
  const leaves = takenLeavesOf(dependencies, employee.id).filter((leave) =>
    isWithin(leave.date, period),
  );
  const requests = dependencies.repositories.requests
    .list()
    .filter(
      (r) => r.applicantId === employee.id && isWithin(r.targetDate, period),
    );
  const history = punchHistoryOf(dependencies, employee.id, period);
  return {
    style,
    styleOn,
    patternOn,
    period,
    result,
    punchesByDate,
    leaves,
    requests,
    history,
    flexSettlement: flex,
    variablePeriod: variable,
  };
}
