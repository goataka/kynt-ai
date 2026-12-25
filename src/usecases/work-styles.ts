import { toBusinessDate } from "../domain/business-date";
import { closingPeriodOf, daysOf, monthOfDate } from "../domain/closing";
import { workStyleIdOn, type Employee } from "../domain/employee";
import { flexSettlementMonthsOf } from "../domain/flex-settlement";
import { addDays } from "../domain/calendar";
import {
  sectionFixDaysBefore,
  variablePeriodMonthsFor,
  yearlyScheduleProblemsOf,
} from "../domain/variable-yearly";
import { periodFrameMinutesOf } from "../domain/time-calculation";
import {
  WorkStyleKind,
  patternScheduledMinutesOf,
  weeklyWorkDaysOf,
  workStyleKindLabels,
  usesPatterns,
  workStyleProblemsOf,
  type WorkStyle,
} from "../domain/work-style";
import { actorOf } from "./actor";
import { recordAudit } from "./audit";
import { reopenConfirmedMonths } from "./monthly-close";
import { changeNoteText, type ChangeNote } from "../domain/rule-change";
import { styleIdForDate, usableAssignmentsOf } from "./shift-assignments";
import type { Dependencies } from "./dependencies";
import { problemsError, withField } from "./input-field";

/**
 * 勤務形態の管理。要件 B-01 から B-06、画面 S-14
 * 人事・労務とシステム管理者が登録と変更をできる。削除はしない（過去の勤務表が使うため）
 */
export class WorkStyleRuleError extends Error {}

export const canManageWorkStyles = (actor: Employee) =>
  actor.roles.includes("hr") || actor.roles.includes("admin");

const idPattern = /^[A-Za-z0-9-]{1,20}$/;

function describe(style: WorkStyle | undefined) {
  if (!style) return "";
  const hours = (minutes: number) => `${minutes / 60}時間`;
  return [
    style.name,
    workStyleKindLabels[style.kind],
    `所定 ${hours(style.scheduledMinutes)}`,
    `週${weeklyWorkDaysOf(style)}日`,
    style.kind === "discretionary"
      ? `みなし ${hours(style.deemedMinutes)}`
      : "",
    style.startTime && style.endTime
      ? `${style.startTime}から${style.endTime}、休憩${style.breakMinutes ?? 0}分`
      : "",
    style.coreStartTime && style.coreEndTime
      ? `コアタイム ${style.coreStartTime}から${style.coreEndTime}`
      : "",
    flexSettlementMonthsOf(style) > 1
      ? `清算期間 ${flexSettlementMonthsOf(style)}か月（${style.flexSettlementStartMonth ?? ""}から）`
      : "",
    style.kind === WorkStyleKind.variableYearly
      ? `対象期間 ${style.variablePeriodMonths ?? 0}か月（${style.variablePeriodStartMonth ?? ""}から）`
      : "",
    (style.patterns ?? []).length > 0
      ? `勤務パターン ${(style.patterns ?? [])
          .map(
            (p) =>
              `${p.name} ${p.startTime}から${p.endTime} 休憩${p.breakMinutes}分`,
          )
          .join("／")}`
      : "",
  ]
    .filter((part) => part !== "")
    .join("、");
}

/** 勤務パターンの時間。名前は計算に関わらない */
const patternTimesOf = (style: WorkStyle) =>
  JSON.stringify(
    (style.patterns ?? []).map(({ id, startTime, endTime, breakMinutes }) => [
      id,
      startTime,
      endTime,
      breakMinutes,
    ]),
  );

/** その勤務パターンの時間。無ければ空の配列の文字 */
const patternTimesById = (style: WorkStyle, id: string) =>
  patternTimesOf({
    ...style,
    patterns: style.patterns?.filter((p) => p.id === id),
  });

/** 前からある勤務パターンのうち、時間が変わるか、外したもの */
const changedPatternsOf = (before: WorkStyle, after: WorkStyle) =>
  (before.patterns ?? []).filter(
    ({ id }) => patternTimesById(before, id) !== patternTimesById(after, id),
  );

/** 割り当てに使っている勤務パターンが、残っていて時間が変わらないか */
const changesAssignedPattern = (before: WorkStyle, after: WorkStyle) =>
  changedPatternsOf(before, after).length > 0;

const hoursOf = (minutes: number) =>
  `${Math.floor(minutes / 60)}時間${minutes % 60}分`;

/**
 * 1か月単位の変形の勤務パターンの時間を変えると、そのパターンを割り当てた日の所定が変わる
 * 割り当ての変更と同じに、変形期間が始まった後の変更と、総枠を超える変更を断る
 * 要件 B-07、受け入れ基準 AC-B17、AC-B18、法令と機能の対応表の L-13（第32条の2、昭63.1.1 基発1号）
 * 外したパターンは、割り当てに使っていれば別に断る
 */
function assertVariableSchedulesKept(
  dependencies: Dependencies,
  before: WorkStyle | undefined,
  next: WorkStyle,
  users: readonly Employee[],
) {
  if (before?.kind === WorkStyleKind.variableYearly) {
    assertYearlySchedulesKept(dependencies, before, next, users);
    return;
  }
  if (before?.kind !== WorkStyleKind.variableMonthly) return;
  const keptIds = new Set((next.patterns ?? []).map(({ id }) => id));
  const changed = changedPatternsOf(before, next).filter(({ id }) =>
    keptIds.has(id),
  );
  if (changed.length === 0) return;
  const { closingDay } = dependencies.repositories.settings.get();
  const today = toBusinessDate(dependencies.now());
  const minutesOf = (patternId: string) => {
    const pattern = next.patterns?.find(({ id }) => id === patternId);
    return pattern ? patternScheduledMinutesOf(pattern) : 0;
  };
  users.forEach((employee) => {
    const assignments = usableAssignmentsOf(dependencies, employee);
    const months = new Set(
      assignments
        .filter(({ patternId }) => changed.some(({ id }) => id === patternId))
        .map(({ date }) => monthOfDate(date, closingDay)),
    );
    months.forEach((month) => {
      const period = closingPeriodOf(month, closingDay);
      if (workStyleIdOn(employee, period.first) !== next.id) return;
      const inPeriod = assignments.filter(
        ({ date }) => period.first <= date && date <= period.last,
      );
      const pattern = changed.find(({ id }) =>
        inPeriod.some(({ patternId }) => patternId === id),
      );
      if (today >= period.first) {
        throw new WorkStyleRuleError(
          `勤務パターン「${pattern?.name ?? ""}」は、始まった変形期間（${period.first}から${period.last}）に割り当てているので、時間を変えられません（労働基準法第32条の2）。新しい勤務パターンを足して、次の期間から割り当ててください。`,
        );
      }
      const total = inPeriod.reduce(
        (sum, { patternId }) => sum + minutesOf(patternId),
        0,
      );
      const frame = periodFrameMinutesOf(daysOf(period));
      if (total > frame) {
        throw new WorkStyleRuleError(
          `勤務パターン「${pattern?.name ?? ""}」の時間を変えると、${employee.name}さんの変形期間（${period.first}から${period.last}）の所定の合計${hoursOf(total)}が、総枠の${hoursOf(frame)}を超えます（労働基準法第32条の2）。`,
        );
      }
    });
  });
}

/**
 * 1年単位の変形の勤務パターンの時間を変える時。割り当てを決めた月（期限を過ぎた月）に割り当てたパターンは変えられない
 * 期限の前の月だけなら、変えた後の所定で対象期間の限度を確かめる。要件 B-08、受け入れ基準 AC-B34
 */
function assertYearlySchedulesKept(
  dependencies: Dependencies,
  before: WorkStyle,
  next: WorkStyle,
  users: readonly Employee[],
) {
  const keptIds = new Set((next.patterns ?? []).map(({ id }) => id));
  const changed = changedPatternsOf(before, next).filter(({ id }) =>
    keptIds.has(id),
  );
  if (changed.length === 0) return;
  const { closingDay } = dependencies.repositories.settings.get();
  const today = toBusinessDate(dependencies.now());
  users.forEach((employee) => {
    const assignments = usableAssignmentsOf(dependencies, employee);
    const months = new Set(
      assignments
        .filter(({ patternId }) => changed.some(({ id }) => id === patternId))
        .map(({ date }) => monthOfDate(date, closingDay)),
    );
    months.forEach((month) => {
      const period = closingPeriodOf(month, closingDay);
      if (workStyleIdOn(employee, period.first) !== next.id) return;
      const periodMonths = variablePeriodMonthsFor(next, month);
      const index = periodMonths.indexOf(month);
      const deadline = addDays(
        period.first,
        index <= 0 ? -1 : -sectionFixDaysBefore,
      );
      const pattern = changed.find(({ id }) =>
        assignments.some(
          ({ date, patternId }) =>
            patternId === id && period.first <= date && date <= period.last,
        ),
      );
      if (today > deadline) {
        throw new WorkStyleRuleError(
          `勤務パターン「${pattern?.name ?? ""}」は、割り当てを決めた月（${period.first}から${period.last}）に割り当てているので、時間を変えられません（労働基準法第32条の4）。新しい勤務パターンを足して、まだ決めていない月から割り当ててください。`,
        );
      }
      const whole = {
        first: closingPeriodOf(periodMonths[0] ?? month, closingDay).first,
        last: closingPeriodOf(periodMonths.at(-1) ?? month, closingDay).last,
      };
      const problems = yearlyScheduleProblemsOf(
        whole,
        periodMonths.length,
        assignments.map(({ date, patternId }) => {
          const found = next.patterns?.find(({ id }) => id === patternId);
          return {
            date,
            scheduledMinutes: found ? patternScheduledMinutesOf(found) : 0,
          };
        }),
        periodFrameMinutesOf,
      );
      if (problems.length > 0) {
        throw new WorkStyleRuleError(
          `勤務パターン「${pattern?.name ?? ""}」の時間を変えると、${employee.name}さんの割り当てが限度を超えます。${problems.join("")}`,
        );
      }
    });
  });
}

/** 名前のほかが変わったか。始業と終業も、遅刻と早退の計算に使う */
const changesOtherThanName = (before: WorkStyle, after: WorkStyle) =>
  JSON.stringify({ ...before, name: "" }) !==
  JSON.stringify({ ...after, name: "" });

const affectsCalculation = (before: WorkStyle, after: WorkStyle) =>
  before.kind !== after.kind ||
  before.scheduledMinutes !== after.scheduledMinutes ||
  before.deemedMinutes !== after.deemedMinutes ||
  weeklyWorkDaysOf(before) !== weeklyWorkDaysOf(after) ||
  flexSettlementMonthsOf(before) !== flexSettlementMonthsOf(after) ||
  before.flexSettlementStartMonth !== after.flexSettlementStartMonth ||
  before.variablePeriodMonths !== after.variablePeriodMonths ||
  before.variablePeriodStartMonth !== after.variablePeriodStartMonth ||
  changesAssignedPattern(before, after);

/**
 * 勤務形態を登録するか、変える。監査ログに変更前と変更後を残す
 * 締めた月がある人が使っている勤務形態は、計算に関わる値（種類、所定、みなし、週の日数）を変えられない
 * 週の日数は年次有給休暇の付与日数に関わるため、付与済みの日数が変わらないように同じに扱う
 * 締めた月の計算が変わるため。名前と始業・終業の表示は変えられる
 * 勤務パターンは足せる。今あるパターンの時間を変えるか外すのは、締めた月が無い時だけ（AC-B12）
 * 割り当てに使っているパターンは外せない。割り当てた日の所定が分からなくなるため
 */
export function saveWorkStyle(
  dependencies: Dependencies,
  given: Employee,
  style: WorkStyle,
  /** 変更の理由と承認。監査ログの理由に残す。要件 I-07 */
  note?: ChangeNote,
) {
  const actor = actorOf(dependencies, given.id, "勤務形態を登録");
  if (!canManageWorkStyles(actor)) {
    throw new WorkStyleRuleError(
      "勤務形態を登録できるのは、人事・労務とシステム管理者です。",
    );
  }
  const { workStyles, employees, monthlyCloses } = dependencies.repositories;
  if (!idPattern.test(style.id)) {
    throw withField(
      new WorkStyleRuleError(
        "勤務形態の番号は英数字とハイフンで、20文字までにしてください。",
      ),
      "id",
    );
  }
  const next: WorkStyle = {
    ...style,
    name: style.name.trim(),
    deemedMinutes: style.kind === "discretionary" ? style.deemedMinutes : 0,
    patterns: usesPatterns(style.kind) ? style.patterns : undefined,
    coreStartTime: style.kind === "flex" ? style.coreStartTime : undefined,
    coreEndTime: style.kind === "flex" ? style.coreEndTime : undefined,
    flexSettlementMonths:
      style.kind === "flex" && (style.flexSettlementMonths ?? 1) !== 1
        ? style.flexSettlementMonths
        : undefined,
    flexSettlementStartMonth:
      style.kind === "flex" && (style.flexSettlementMonths ?? 1) !== 1
        ? style.flexSettlementStartMonth
        : undefined,
    variablePeriodMonths:
      style.kind === WorkStyleKind.variableYearly
        ? style.variablePeriodMonths
        : undefined,
    variablePeriodStartMonth:
      style.kind === WorkStyleKind.variableYearly
        ? style.variablePeriodStartMonth
        : undefined,
  };
  const problems = workStyleProblemsOf(next);
  if (problems.length > 0) {
    throw problemsError((message) => new WorkStyleRuleError(message), problems);
  }
  const before = workStyles.list().find(({ id }) => id === next.id);
  const userEmployees = employees
    .list()
    .filter(
      (e) =>
        e.workStyleId === next.id ||
        (e.workStyleChanges ?? []).some((c) => c.workStyleId === next.id),
    );
  const users = userEmployees.map(({ id }) => id);
  if (before && affectsCalculation(before, next)) {
    const closed = monthlyCloses
      .list()
      .some(
        ({ employeeId, stage }) =>
          stage === "closed" && users.includes(employeeId),
      );
    if (closed) {
      throw new WorkStyleRuleError(
        "この勤務形態を使う人に締めた月があるので、種類と時間は変えられません。新しい勤務形態を足して、従業員の勤務形態の変更に適用日を付けてください。",
      );
    }
  }
  const keptIds = new Set((next.patterns ?? []).map(({ id }) => id));
  const removedInUse = (before?.patterns ?? []).find(
    (pattern) =>
      !keptIds.has(pattern.id) &&
      // その勤務形態で割り当てた日だけを見る。番号は勤務形態ごとに振るので、ほかの勤務形態の同じ番号は数えない（D-067）
      userEmployees.some((employee) =>
        usableAssignmentsOf(dependencies, employee).some(
          (a) =>
            a.patternId === pattern.id &&
            styleIdForDate(dependencies, employee, a.date) === next.id,
        ),
      ),
  );
  if (removedInUse) {
    throw new WorkStyleRuleError(
      `勤務パターン「${removedInUse.name}」はシフトに割り当てているので外せません。`,
    );
  }
  assertVariableSchedulesKept(dependencies, before, next, userEmployees);
  workStyles.save(next);
  // 名前のほかが変わると、遅刻や早退、コア時間、所定の計算が変わる。確定や承認をした月は未確定に戻す（D-057）
  if (before && changesOtherThanName(before, next)) {
    users.forEach((id) =>
      reopenConfirmedMonths(
        dependencies,
        actor.id,
        id,
        `勤務形態「${next.name}」の決まりが変わった`,
      ),
    );
  }
  recordAudit(dependencies, {
    actorId: actor.id,
    action: before ? "workStyle.update" : "workStyle.create",
    targetId: next.id,
    detail: next.name,
    before: describe(before),
    after: describe(next),
    reason: changeNoteText(note),
  });
}
