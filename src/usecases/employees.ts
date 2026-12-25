import { isPrivilegedEmployee } from "../domain/privileged-employee";
import {
  describeFixedTermContract,
  fixedTermContractProblemOf,
} from "../domain/fixed-term-contract";
import {
  describeOtherEmployerHours,
  otherEmployerHoursProblemOf,
} from "../domain/other-employer-hours";
import { describePeriod, periodProblemOf } from "../domain/date-period";
import {
  absenceProblemOf,
  describeAbsence,
  type AbsencePeriod,
} from "../domain/absence";
import { isDateText, toBusinessDate } from "../domain/business-date";
import {
  addDays,
  describeWeekdays,
  weekdayProblemOf,
} from "../domain/calendar";
import { closingPeriodOf, monthOfDate } from "../domain/closing";
import {
  isSecondJobWithinLimit,
  SecondJobOrder,
  secondJobIn,
  secondJobLimitSumHours,
  type Employee,
  type EmployeeId,
  type WorkStyleChange,
  driverVehicleLabels,
  employeeOn,
  employeesOn,
} from "../domain/employee";
import { inputProblem, type InputProblem } from "../domain/input-problem";
import { CloseStage } from "../domain/monthly-close";
import { reopenConfirmedMonths } from "./monthly-close";
import { Role, roleLabels } from "../domain/role";
import type { WorkStyle } from "../domain/work-style";
import { actorOf } from "./actor";
import { recordAudit } from "./audit";
import { parseCsv, toCsv } from "./csv";
import { stampAssignmentsBeforeStyleChange } from "./shift-assignments";
import type { Dependencies } from "./dependencies";
import { problemsError, withField, withFields } from "./input-field";

/**
 * 従業員の管理。要件 H-01、H-02、画面 S-13
 * 人事・労務とシステム管理者が登録と変更をできる。削除はせず、退職日で扱う
 * システム管理者の権限を付けたり外したりできるのは、システム管理者だけ
 */
export class EmployeeRuleError extends Error {}

export function canManageEmployees(actor: Employee) {
  return actor.roles.includes("hr") || actor.roles.includes("admin");
}

/** 番号は英数字とハイフンだけ。CSVと画面で扱いやすくするため */
const idPattern = /^[A-Za-z0-9-]{1,20}$/;

/** 上長をたどって、自分に戻るか */
function makesCycle(
  employeeId: EmployeeId,
  managerId: EmployeeId | undefined,
  employees: readonly Employee[],
) {
  const seen = new Set<EmployeeId>([employeeId]);
  let current = managerId;
  while (current !== undefined) {
    if (seen.has(current)) return true;
    seen.add(current);
    const next = employees.find(({ id }) => id === current);
    current = next?.managerId;
  }
  return false;
}

/** 勤務形態の変更の入力の項目の名前。変更は適用日で区別する */
export const workStyleChangeFieldOf = (from: string) =>
  `workStyleChanges.${from}`;

/** 登録の前に確かめる。直すべきことを、関わる入力の項目とともに返す（AC-K11） */
export function employeeProblemsOf(
  employee: Employee,
  employees: readonly Employee[],
  workStyles: readonly WorkStyle[],
  closingDay?: number | undefined,
): InputProblem[] {
  const problems: InputProblem[] = [];
  const others = employees.filter(({ id }) => id !== employee.id);
  const exists = (id: EmployeeId) => others.some((other) => other.id === id);
  if (!idPattern.test(employee.id)) {
    problems.push(
      inputProblem(
        "番号は英数字とハイフンで、20文字までにしてください。",
        "id",
      ),
    );
  }
  if (employee.name.trim() === "") {
    problems.push(inputProblem("氏名を入れてください。", "name"));
  }
  if (employee.roles.length === 0) {
    problems.push(inputProblem("権限を1つ以上選んでください。", "roles"));
  }
  if (!isDateText(employee.hireDate)) {
    problems.push(
      inputProblem("入社日は年-月-日で入れてください。", "hireDate"),
    );
  }
  if (employee.retireDate !== undefined) {
    if (!isDateText(employee.retireDate)) {
      problems.push(
        inputProblem("退職日は年-月-日で入れてください。", "retireDate"),
      );
    } else if (employee.retireDate < employee.hireDate) {
      problems.push(
        inputProblem(
          "退職日は入社日より後にしてください。",
          "hireDate",
          "retireDate",
        ),
      );
    }
  }
  if (employee.adultDate !== undefined && !isDateText(employee.adultDate)) {
    problems.push(
      inputProblem("18歳になる日は年-月-日で入れてください。", "adultDate"),
    );
  }
  // 子の看護等休暇と介護休暇の対象の人数は、0以上の整数。AC-E36
  for (const [field, label] of [
    ["childCareCount", "子の看護等休暇の対象の子の人数"],
    ["familyCareCount", "介護休暇の対象の家族の人数"],
  ] as const) {
    const count = employee[field];
    if (count !== undefined && (!Number.isInteger(count) || count < 0)) {
      problems.push(
        inputProblem(`${label}は0以上の整数で入れてください。`, field),
      );
    }
  }
  // 災害の復旧と復興の業務の期間。AC-F34
  const disasterProblem = periodProblemOf(
    employee.disasterRecoveryPeriods,
    "災害の復旧と復興の業務",
  );
  if (disasterProblem !== undefined) {
    problems.push(inputProblem(disasterProblem, "disasterRecoveryPeriods"));
  }
  // 副業や兼業の相手の会社の時間の申告。AC-C37
  const otherProblem = otherEmployerHoursProblemOf(employee.otherEmployerHours);
  if (otherProblem !== undefined) {
    problems.push(inputProblem(otherProblem, "otherEmployerHours"));
  }
  // 有期の契約。AC-E39
  const contractProblem = fixedTermContractProblemOf(
    employee.fixedTermContract,
  );
  if (contractProblem !== undefined) {
    problems.push(inputProblem(contractProblem, "fixedTermContract"));
  }
  // 休業や休職の期間。AC-E24
  const absenceProblem = absenceProblemOf(employee.absencePeriods);
  if (absenceProblem !== undefined) {
    problems.push(inputProblem(absenceProblem, "absencePeriods"));
  }
  if (!workStyles.some(({ id }) => id === employee.workStyleId)) {
    problems.push(inputProblem("勤務形態を選んでください。", "workStyleId"));
  }
  // 副業の管理モデルの上限は、2つの会社の合計で80時間以内。AC-H16、L-56
  if (
    employee.secondJob !== undefined &&
    !isSecondJobWithinLimit(employee.secondJob)
  ) {
    problems.push(
      inputProblem(
        `副業の上限は、自社と相手の会社の合計を${secondJobLimitSumHours}時間以内にしてください。`,
        "secondJob",
      ),
    );
  }
  // 副業の開始日と終了日。AC-H17
  const job = employee.secondJob;
  if (job !== undefined) {
    if (!isDateText(job.from)) {
      problems.push(
        inputProblem("副業の開始日は年-月-日で入れてください。", "secondJob"),
      );
    } else if (
      job.until !== undefined &&
      (!isDateText(job.until) || job.until < job.from)
    ) {
      problems.push(
        inputProblem(
          "副業の終了日は、開始日以後の年-月-日で入れてください。",
          "secondJob",
        ),
      );
    }
  }
  // 人ごとの休日の曜日も、会社の暦と同じく法定休日を1つ置き、所定休日と重ねない。AC-H19、L-03
  const weekdayProblem =
    employee.holidayWeekdays === undefined
      ? undefined
      : weekdayProblemOf(employee.holidayWeekdays);
  if (weekdayProblem !== undefined) {
    problems.push(inputProblem(weekdayProblem, "holidayWeekdays"));
  }
  if (employee.managerId !== undefined) {
    if (!exists(employee.managerId)) {
      problems.push(
        inputProblem(
          `上長の番号 ${employee.managerId} の人がいません。`,
          "managerId",
        ),
      );
    } else if (makesCycle(employee.id, employee.managerId, employees)) {
      problems.push(
        inputProblem(
          "上長をたどると本人に戻ります。上長を見直してください。",
          "managerId",
        ),
      );
    }
  }
  const delegatePeriodProblem = periodProblemOf(
    employee.delegatePeriod && [employee.delegatePeriod],
    "代理承認者の期間",
  );
  if (delegatePeriodProblem !== undefined) {
    problems.push(inputProblem(delegatePeriodProblem, "delegatePeriod"));
  } else if (
    employee.delegatePeriod !== undefined &&
    employee.delegateId === undefined
  ) {
    problems.push(
      inputProblem(
        "代理承認者の期間を入れる時は、代理承認者も選んでください。",
        "delegatePeriod",
      ),
    );
  }
  if (employee.delegateId !== undefined && !exists(employee.delegateId)) {
    problems.push(
      inputProblem(
        `代理承認者の番号 ${employee.delegateId} の人がいません。`,
        "delegateId",
      ),
    );
  }
  return [
    ...problems,
    ...transferProblemsOf(employee, employees),
    ...workStyleChangeProblemsOf(employee, workStyles, closingDay),
  ];
}

/**
 * 前もって入れた異動を確かめる。要件 H-06、受け入れ基準 AC-H21
 * 適用日は日付で、所属は空にしない。新しい上長は、いる人で、本人でなく、適用日にたどって本人に戻らない人
 */
function transferProblemsOf(
  employee: Employee,
  employees: readonly Employee[],
): InputProblem[] {
  const { transfer } = employee;
  if (transfer === undefined) return [];
  const problems: InputProblem[] = [];
  if (!isDateText(transfer.effectiveDate)) {
    problems.push(
      inputProblem("異動の適用日を入れてください。", "transfer.effectiveDate"),
    );
  }
  if (transfer.department.trim() === "") {
    problems.push(
      inputProblem("異動の後の所属を入れてください。", "transfer.department"),
    );
  }
  const managerId = transfer.managerId;
  if (managerId !== undefined) {
    const others = employees.filter(({ id }) => id !== employee.id);
    if (!others.some(({ id }) => id === managerId)) {
      problems.push(
        inputProblem(
          `異動の後の上長の番号 ${managerId} の人がいません。`,
          "transfer.managerId",
        ),
      );
    } else if (
      isDateText(transfer.effectiveDate) &&
      makesCycle(
        employee.id,
        managerId,
        employeesOn(employees, transfer.effectiveDate),
      )
    ) {
      problems.push(
        inputProblem(
          "異動の後の上長をたどると本人に戻ります。上長を見直してください。",
          "transfer.managerId",
        ),
      );
    }
  }
  return problems;
}

/**
 * 適用日を過ぎた異動を、今の所属と上長に移す。次の異動を入れられるようにするため。要件 H-06
 */
function settleTransfer(employee: Employee, today: string): Employee {
  const { transfer } = employee;
  // 日付でない適用日や空の所属は移さず、確かめで断る
  if (
    transfer === undefined ||
    !isDateText(transfer.effectiveDate) ||
    transfer.department.trim() === ""
  ) {
    return employee;
  }
  if (today < transfer.effectiveDate) return employee;
  return { ...employeeOn(employee, today), transfer: undefined };
}

const describeTransfer = ({ transfer }: Employee) =>
  transfer === undefined
    ? "なし"
    : `${transfer.effectiveDate}から ${transfer.department} 上長 ${transfer.managerId ?? "なし"}`;

/**
 * 勤務形態の変更を確かめる。要件 B-09
 * 適用日は締めの期間の初日に限り、入社日より後。同じ適用日は1つ。AC-B11
 */
function workStyleChangeProblemsOf(
  employee: Employee,
  workStyles: readonly WorkStyle[],
  closingDay: number | undefined,
): InputProblem[] {
  const changes = employee.workStyleChanges ?? [];
  const problems: InputProblem[] = [];
  const froms = changes.map(({ from }) => from);
  changes.forEach(({ from, workStyleId }) => {
    const field = workStyleChangeFieldOf(from);
    if (!isDateText(from)) {
      problems.push(
        inputProblem(
          `勤務形態の適用日 ${from} は年-月-日で入れてください。`,
          field,
        ),
      );
      return;
    }
    const first = closingPeriodOf(
      monthOfDate(from, closingDay),
      closingDay,
    ).first;
    if (from !== first) {
      problems.push(
        inputProblem(
          `勤務形態の適用日は締めの期間の初日にしてください。${from} なら ${first} です。`,
          field,
        ),
      );
    }
    if (from <= employee.hireDate) {
      problems.push(
        inputProblem(
          `勤務形態の適用日 ${from} は入社日より後にしてください。`,
          field,
        ),
      );
    }
    if (!workStyles.some(({ id }) => id === workStyleId)) {
      problems.push(
        inputProblem(`勤務形態 ${workStyleId} がありません。`, field),
      );
    }
  });
  const twice = froms.find((from, index) => froms.indexOf(from) !== index);
  if (twice !== undefined) {
    problems.push(
      inputProblem(
        `勤務形態の適用日 ${twice} が2つあります。`,
        workStyleChangeFieldOf(twice),
      ),
    );
  }
  return problems;
}

const describeChanges = (employee: Employee) =>
  (employee.workStyleChanges ?? [])
    .map(({ from, workStyleId }) => `${from}から${workStyleId}`)
    .join("・");

function describeSecondJob({ secondJob }: Employee) {
  if (secondJob === undefined) return "なし";
  const order = secondJob.order === "first" ? "自社が先" : "自社が後";
  return `${order} 自社の上限${secondJob.ownLimitHours}時間 相手の上限${secondJob.otherLimitHours}時間 ${secondJob.from}から${secondJob.until ?? ""}`;
}

function describe(employee: Employee | undefined) {
  if (!employee) return "";
  return [
    employee.name,
    employee.department,
    `上長 ${employee.managerId ?? "なし"}`,
    `異動 ${describeTransfer(employee)}`,
    `代理 ${employee.delegateId ?? "なし"}${employee.delegatePeriod ? `（${describePeriod(employee.delegatePeriod)}）` : ""}`,
    employee.roles.map((role) => roleLabels[role]).join("・"),
    `勤務形態 ${employee.workStyleId}`,
    `勤務形態の変更 ${describeChanges(employee) || "なし"}`,
    `入社 ${employee.hireDate}`,
    `退職 ${employee.retireDate ?? "なし"}`,
    `副業 ${describeSecondJob(employee)}`,
    `社会保険に入っていない短時間の人 ${employee.shortTimeUninsured === true ? "はい" : "いいえ"}`,
    `ほかの会社の時間の申告 ${describeOtherEmployerHours(employee.otherEmployerHours)}`,
    `有期の契約 ${describeFixedTermContract(employee.fixedTermContract)}`,
    `運転の業務 ${employee.driver === true ? `あり（${employee.driverVehicle === undefined ? "車の種類は選んでいない" : driverVehicleLabels[employee.driverVehicle]}）` : "なし"}`,
    `災害の復旧と復興の業務 ${employee.disasterRecoveryPeriods?.map(describePeriod).join("・") || "なし"}`,
    `休日の曜日 ${employee.holidayWeekdays === undefined ? "会社と同じ" : describeWeekdays(employee.holidayWeekdays)}`,
    `18歳になる日 ${employee.adultDate ?? "なし"}`,
    `看護の対象の子 ${employee.childCareCount ?? 0}人`,
    `介護の対象の家族 ${employee.familyCareCount ?? 0}人`,
    `休業と休職 ${employee.absencePeriods?.map(describeAbsence).join("・") || "なし"}`,
  ].join("、");
}

/**
 * 人事・労務が仮のパスワードを発行した人を、人事・労務が従業員のほかの役割、上長、代理承認者にする変更を断る
 * 発行した人はそのパスワードを知っているので、なりすまして承認や権限を使えてしまう。システム管理者は変えられ、発行し直すと印は外れる（AC-K75）
 */
function checkHrIssuedNotPrivileged(
  dependencies: Dependencies,
  actor: Employee,
  current: readonly Employee[],
  merged: readonly Employee[],
) {
  if (actor.roles.includes("admin")) return;
  const { credentials } = dependencies.repositories;
  const raised = merged.find(
    ({ id }) =>
      credentials.find(id)?.issuedByHr === true &&
      !isPrivilegedEmployee(current, id) &&
      isPrivilegedEmployee(merged, id),
  );
  if (raised !== undefined) {
    throw withFields(
      new EmployeeRuleError(
        `${raised.id}は人事・労務が仮のパスワードを発行した人なので、従業員のほかの役割、上長、代理承認者にできるのはシステム管理者だけです。システム管理者に頼んでください。`,
      ),
      ["roles", "managerId", "delegateId"],
    );
  }
}

function checkAdminRole(
  actor: Employee,
  before: Employee | undefined,
  after: Employee,
  employees: readonly Employee[],
) {
  const wasAdmin = before?.roles.includes("admin") ?? false;
  const isAdmin = after.roles.includes("admin");
  if (wasAdmin !== isAdmin && !actor.roles.includes("admin")) {
    throw withField(
      new EmployeeRuleError(
        "システム管理者の権限を変えられるのは、システム管理者だけです。",
      ),
      "roles",
    );
  }
  const adminsAfter = employees
    .map((e) => (e.id === after.id ? after : e))
    .filter((e) => e.roles.includes("admin") && e.retireDate === undefined);
  if (wasAdmin && adminsAfter.length === 0) {
    throw withField(
      new EmployeeRuleError(
        "退職日の無いシステム管理者が1人もいなくなるので、変えられません。",
      ),
      // 権限を外したか、退職日を入れたか
      isAdmin ? "retireDate" : "roles",
    );
  }
}

/**
 * 足す・外す勤務形態の変更が効く期間。適用日から、次の変更の適用日の前日まで。次が無ければ以後ずっと（last は undefined）
 * 次の変更は、足す変更は変えた後の、外す変更は変える前の変更から探す
 */
function affectedRangeOf(
  change: WorkStyleChange,
  changes: readonly WorkStyleChange[],
) {
  const next = changes
    .map(({ from }) => from)
    .filter((from) => from > change.from)
    .toSorted()
    .at(0);
  return {
    first: change.from,
    last: next === undefined ? undefined : addDays(next, -1),
  };
}

/**
 * 締めた月に効く勤務形態の変更は、足せず外せない。締めた月の計算が変わるため。要件 B-09、G-02、受け入れ基準 AC-B12
 * 適用日が締めた月より前でも、次の変更までの間に締めた月があれば断る
 */
/**
 * 副業・兼業の変更で、締めた月の計算が変わる時は断る。AC-H17
 * 計算が変わるのは、自社が後かどうか（AC-C28）。上限は知らせにだけ使うため、締めた月があっても変えられる
 */
function checkClosedSecondJob(
  dependencies: Dependencies,
  before: Employee | undefined,
  after: Employee,
) {
  if (!before) return;
  const later = (employee: Employee, period: { first: string; last: string }) =>
    secondJobIn(employee, period)?.order === SecondJobOrder.later;
  const { closingDay } = dependencies.repositories.settings.get();
  const changed = dependencies.repositories.monthlyCloses
    .list()
    .filter(
      ({ employeeId, stage }) =>
        employeeId === after.id && stage === CloseStage.closed,
    )
    .map(({ month }) => ({ month, ...closingPeriodOf(month, closingDay) }))
    .filter((period) => later(before, period) !== later(after, period))
    .toSorted((a, b) => a.month.localeCompare(b.month))
    .at(0);
  if (changed) {
    throw withField(
      new EmployeeRuleError(
        `この副業・兼業の変更は、締めた月（${changed.month}分）の法定外の計算を変えるので、できません。開始日か終了日を締めていない月にするか、先に締めと出力のタブで、その月の締めを解除してください。`,
      ),
      "secondJob",
    );
  }
}

const weekdaysKey = (employee: Employee) => {
  const own = employee.holidayWeekdays;
  return own === undefined
    ? ""
    : `${own.legalHolidayWeekday}:${[...new Set(own.scheduledHolidayWeekdays)].sort().join()}`;
};

/**
 * 人ごとの休日の曜日は日付を問わずに効くため、その人に締めた月があれば変えない。会社の暦の曜日の守り（AC-H14）に合わせる。AC-H19
 */
function checkClosedHolidayWeekdays(
  dependencies: Dependencies,
  before: Employee | undefined,
  after: Employee,
) {
  if (!before || weekdaysKey(before) === weekdaysKey(after)) return;
  const closed = dependencies.repositories.monthlyCloses
    .list()
    .filter(
      ({ employeeId, stage }) =>
        employeeId === after.id && stage === CloseStage.closed,
    )
    .toSorted((a, b) => a.month.localeCompare(b.month))
    .at(0);
  if (closed) {
    throw withField(
      new EmployeeRuleError(
        `締めた月（${closed.month}分）があるので、この人の休日の曜日は変えられません。曜日の決まりは締めた月の計算にも及ぶためです。先に締めと出力のタブで、その月の締めを解除してください。`,
      ),
      "holidayWeekdays",
    );
  }
}

function checkClosedChanges(
  dependencies: Dependencies,
  before: Employee | undefined,
  after: Employee,
) {
  if (!before) return;
  const key = ({ from, workStyleId }: WorkStyleChange) =>
    `${from}:${workStyleId}`;
  const beforeChanges = before.workStyleChanges ?? [];
  const afterChanges = after.workStyleChanges ?? [];
  const beforeKeys = beforeChanges.map(key);
  const afterKeys = afterChanges.map(key);
  const ranges = [
    ...afterChanges
      .filter((c) => !beforeKeys.includes(key(c)))
      .map((c) => affectedRangeOf(c, afterChanges)),
    ...beforeChanges
      .filter((c) => !afterKeys.includes(key(c)))
      .map((c) => affectedRangeOf(c, beforeChanges)),
  ];
  const { closingDay } = dependencies.repositories.settings.get();
  const closedPeriods = dependencies.repositories.monthlyCloses
    .list()
    .filter(
      ({ employeeId, stage }) =>
        employeeId === after.id && stage === CloseStage.closed,
    )
    .map(({ month }) => ({ month, ...closingPeriodOf(month, closingDay) }));
  for (const range of ranges) {
    const closed = closedPeriods
      .filter(
        (period) =>
          period.last >= range.first &&
          (range.last === undefined || period.first <= range.last),
      )
      .toSorted((a, b) => a.month.localeCompare(b.month))
      .at(0);
    if (closed) {
      throw withField(
        new EmployeeRuleError(
          `${range.first} からの勤務形態の変更は、締めた月（${closed.month}分）の計算を変えるので、足すことも外すこともできません。先に締めと出力のタブで、その月の締めを解除してください。`,
        ),
        workStyleChangeFieldOf(range.first),
      );
    }
  }
  if (
    before.workStyleId !== after.workStyleId &&
    dependencies.repositories.monthlyCloses
      .list()
      .some(
        ({ employeeId, stage }) =>
          employeeId === after.id && stage === CloseStage.closed,
      )
  ) {
    throw withField(
      new EmployeeRuleError(
        "締めた月があるので、最初の勤務形態は変えられません。勤務形態の変更に適用日を付けて足してください。",
      ),
      "workStyleId",
    );
  }
}

/** 日付の範囲。last が無い時は終わりが無い */
type DayRange = Readonly<{ first: string; last: string | undefined }>;

const earlier = (a: string, b: string) => (a < b ? a : b);

/**
 * 入社日、退職日、休業と休職の期間の変更で、計算が変わる日の範囲。
 * 在籍していない日と休業の日は記録なしにしないため、勤務表と給与向けの集計が変わる（D-059）
 * 入社日は年休の付与日も決めるので、早い方の日から後をすべて範囲にする（D-064）
 */
function employmentRangesOf(
  before: Employee,
  after: Employee,
): { field: string; range: DayRange }[] {
  const ranges: { field: string; range: DayRange }[] = [];
  if (before.hireDate !== after.hireDate) {
    // 年休の付与日は入社日から決まるため、早い方の日より後のすべての月の年休の残りと管理簿が変わる（D-064）
    ranges.push({
      field: "hireDate",
      range: {
        first: earlier(before.hireDate, after.hireDate),
        last: undefined,
      },
    });
  }
  if (before.retireDate !== after.retireDate) {
    const [first, last] = [before.retireDate, after.retireDate].toSorted(
      (a, b) => (a ?? "9999").localeCompare(b ?? "9999"),
    );
    if (first !== undefined) {
      ranges.push({
        field: "retireDate",
        range: { first: addDays(first, 1), last },
      });
    }
  }
  const key = (period: AbsencePeriod) => JSON.stringify(period);
  const beforeKeys = (before.absencePeriods ?? []).map(key);
  const afterKeys = (after.absencePeriods ?? []).map(key);
  [
    ...(before.absencePeriods ?? []).filter((p) => !afterKeys.includes(key(p))),
    ...(after.absencePeriods ?? []).filter((p) => !beforeKeys.includes(key(p))),
  ].forEach(({ from, until }) =>
    ranges.push({
      field: "absencePeriods",
      range: { first: from, last: until },
    }),
  );
  return ranges;
}

/**
 * 入社日、退職日、休業と休職の期間の変更で、締めた月の計算が変わる時は断る。D-059、AC-G18
 * 締めた月の期間に及ばない変更（締めた月より後の退職日など）は受け付ける。
 * ほかの会社の時間、災害の復旧の期間、18歳になる日は、36協定と年少者の見張りの知らせにだけ使い、
 * 締めた月の集計を変えないので、締めた後の申告や訂正を受け付ける
 */
function checkClosedEmployment(
  dependencies: Dependencies,
  before: Employee | undefined,
  after: Employee,
) {
  if (!before) return;
  const { closingDay } = dependencies.repositories.settings.get();
  const closedPeriods = dependencies.repositories.monthlyCloses
    .list()
    .filter(
      ({ employeeId, stage }) =>
        employeeId === after.id && stage === CloseStage.closed,
    )
    .map(({ month }) => ({ month, ...closingPeriodOf(month, closingDay) }))
    .toSorted((a, b) => a.month.localeCompare(b.month));
  for (const { field, range } of employmentRangesOf(before, after)) {
    const closed = closedPeriods.filter(
      (period) =>
        period.last >= range.first &&
        (range.last === undefined || period.first <= range.last),
    );
    if (closed.length > 0) {
      // 解除の要る月をすべて示す。入社日の直しは、早い方の日より後の締めた月をすべて解除する（D-064）
      const months = closed.map(({ month }) => `${month}分`).join("、");
      throw withField(
        new EmployeeRuleError(
          `この${employmentFieldLabels[field]}の変更は、締めた月（${months}）の計算を変えるので、できません。締めていない月に及ぶ日にするか、先に締めと出力のタブで、${closed.length === 1 ? "その月" : "これらの月"}の締めを解除してください。`,
        ),
        field,
      );
    }
  }
}

const employmentFieldLabels: Record<string, string> = {
  hireDate: "入社日",
  retireDate: "退職日",
  absencePeriods: "休業や休職の期間",
};

/**
 * 月の計算に関わる従業員の情報と、締めた月がある時の扱い。
 * 変わると、確定や承認をした月を未確定に戻す（D-057）。情報を足す時は、締めた月の扱いも決めて書く（D-059）
 */
const calculationFields = {
  hireDate:
    "前と後の早い方の日より後に締めた月があれば断る。年休の付与日が変わるため（checkClosedEmployment、D-064）",
  retireDate: "締めた月に及ぶ変更を断る（checkClosedEmployment）",
  adultDate: "年少者の見張りの知らせにだけ使うので、締めた後も受け付ける",
  workStyleId: "締めた月があれば断る（checkClosedChanges）",
  workStyleChanges: "締めた月に効く変更を断る（checkClosedChanges）",
  secondJob: "締めた月の法定外が変わる変更を断る（checkClosedSecondJob）",
  otherEmployerHours:
    "36協定の見張りの知らせにだけ使うので、締めた後も受け付ける",
  holidayWeekdays: "締めた月があれば断る（checkClosedHolidayWeekdays）",
  hourlyWage: "締めた月は締めた時の賃金で出す（premiumWageRowsOf）",
  disasterRecoveryPeriods:
    "36協定の見張りの知らせにだけ使うので、締めた後も受け付ける",
  absencePeriods: "締めた月に及ぶ変更を断る（checkClosedEmployment）",
} as const satisfies Partial<Record<keyof Employee, string>>;

const calculationKeyOf = (employee: Employee) =>
  JSON.stringify(
    (Object.keys(calculationFields) as (keyof typeof calculationFields)[]).map(
      (field) => employee[field],
    ),
  );

/** 従業員を登録するか、変える。監査ログに変更前と変更後を残す。要件 H-01、I-01 */
export function saveEmployee(
  dependencies: Dependencies,
  actor: Employee,
  employee: Employee,
) {
  saveEmployees(dependencies, actor, [employee]);
}

/**
 * 複数の従業員を、まとめて確かめてから登録する。1人でも問題があれば1人も登録しない
 * 権限は、保存されている操作する人で確かめる。監査ログには、変える前の権限を残す（本人が自分の権限を変える時のため）
 */
function saveEmployees(
  dependencies: Dependencies,
  given: Employee,
  received: readonly Employee[],
) {
  let incoming = received;
  const actor = actorOf(dependencies, given.id, "従業員を登録");
  if (!canManageEmployees(actor)) {
    throw new EmployeeRuleError(
      "従業員を登録できるのは、人事・労務とシステム管理者です。",
    );
  }
  const { employees, workStyles, settings } = dependencies.repositories;
  const { closingDay } = settings.get();
  const current = employees.list();
  const ids = incoming.map(({ id }) => id);
  const duplicated = ids.find((id, index) => ids.indexOf(id) !== index);
  if (duplicated !== undefined) {
    throw new EmployeeRuleError(`番号 ${duplicated} が2回出てきます。`);
  }
  // 適用日を過ぎた異動は、今の所属と上長に移してから確かめて残す（要件 H-06）
  const today = toBusinessDate(dependencies.now());
  incoming = incoming.map((employee) => settleTransfer(employee, today));
  const merged = [
    ...current.filter(({ id }) => !ids.includes(id)),
    ...incoming,
  ];
  const problems = incoming.flatMap((employee) =>
    employeeProblemsOf(employee, merged, workStyles.list(), closingDay).map(
      (problem) => ({
        ...problem,
        message: `${employee.id || "番号の無い従業員"}：${problem.message}`,
      }),
    ),
  );
  if (problems.length > 0) {
    throw problemsError((message) => new EmployeeRuleError(message), problems);
  }
  checkHrIssuedNotPrivileged(dependencies, actor, current, merged);
  incoming.forEach((employee) => {
    const before = current.find(({ id }) => id === employee.id);
    checkAdminRole(actor, before, employee, merged);
    checkClosedChanges(dependencies, before, employee);
    checkClosedSecondJob(dependencies, before, employee);
    checkClosedHolidayWeekdays(dependencies, before, employee);
    checkClosedEmployment(dependencies, before, employee);
  });
  incoming.forEach((employee) => {
    const before = current.find(({ id }) => id === employee.id);
    // 勤務形態を変える前に、今ある割り当てに前の勤務形態を残す。変更の後の日で、新しい勤務形態の同じ番号のパターンに読み替えないため（D-067）
    if (before)
      stampAssignmentsBeforeStyleChange(dependencies, before, employee);
    employees.save(employee);
    // 計算に関わる情報が変わると、確定や承認をした月の中身が変わる。未確定に戻す（D-057）
    if (before && calculationKeyOf(before) !== calculationKeyOf(employee)) {
      reopenConfirmedMonths(
        dependencies,
        actor.id,
        employee.id,
        "従業員の勤務形態や休日など、計算に関わる情報が変わった",
      );
    }
    recordAudit(dependencies, {
      actorId: actor.id,
      actorRoles: actor.roles,
      action: before ? "employee.update" : "employee.create",
      targetId: employee.id,
      detail: employee.name,
      before: describe(before),
      after: describe(employee),
    });
  });
}

/** CSVの列。権限は「・」でなく「;」で区切る */
export const employeeColumns = [
  "番号",
  "氏名",
  "所属",
  "上長の番号",
  "代理承認者の番号",
  "権限",
  "勤務形態",
  "入社日",
  "退職日",
] as const;

const roleSeparator = ";";

function roleOf(text: string): Role | undefined {
  const value = text.trim();
  const byLabel = (Object.keys(roleLabels) as Role[]).find(
    (role) => roleLabels[role] === value,
  );
  if (byLabel) return byLabel;
  return (Object.values(Role) as string[]).includes(value)
    ? (value as Role)
    : undefined;
}

const optional = (value: string | undefined) => {
  const trimmed = value?.trim() ?? "";
  return trimmed === "" ? undefined : trimmed;
};

/** 従業員をCSVにする。そのまま読み込みのひな形に使える */
export function toEmployeeCsv(employees: readonly Employee[]) {
  return toCsv([
    [...employeeColumns],
    ...employees.map((e) => [
      e.id,
      e.name,
      e.department,
      e.managerId ?? "",
      e.delegateId ?? "",
      e.roles.map((role) => roleLabels[role]).join(roleSeparator),
      e.workStyleId,
      e.hireDate,
      e.retireDate ?? "",
    ]),
  ]);
}

/** CSVを読み、従業員の配列にする。読めない行は理由を返す */
export function parseEmployeeCsv(text: string): Employee[] {
  const [header, ...rows] = parseCsv(text);
  const expected = employeeColumns.join(",");
  if (header?.map((cell) => cell.trim()).join(",") !== expected) {
    throw new EmployeeRuleError(
      `1行目は「${expected}」にしてください。書き出したCSVをひな形に使えます。`,
    );
  }
  const problems: string[] = [];
  const employees = rows.map((cells, index): Employee => {
    const [
      id = "",
      name = "",
      department = "",
      managerId,
      delegateId,
      roleText = "",
      workStyleId = "",
      hireDate = "",
      retireDate,
    ] = cells;
    const roleNames = roleText
      .split(roleSeparator)
      .map((r) => r.trim())
      .filter((r) => r !== "");
    const roles = roleNames.map(roleOf);
    const unknown = roleNames.filter((_, i) => roles[i] === undefined);
    if (unknown.length > 0) {
      problems.push(
        `${index + 2}行目：権限「${unknown.join("、")}」はありません。`,
      );
    }
    return {
      id: id.trim(),
      name: name.trim(),
      department: department.trim(),
      managerId: optional(managerId),
      delegateId: optional(delegateId),
      roles: roles.filter((role) => role !== undefined),
      workStyleId: workStyleId.trim(),
      hireDate: hireDate.trim(),
      retireDate: optional(retireDate),
    };
  });
  if (problems.length > 0) throw new EmployeeRuleError(problems.join("\n"));
  if (employees.length === 0) {
    throw new EmployeeRuleError("2行目から従業員を書いてください。");
  }
  return employees;
}

/**
 * CSVで従業員を一括で登録する。要件 H-02
 * 番号がある人は変更、無い人は登録。1行でも問題があれば1人も登録しない
 * パスワードはCSVに入れず、パスワードの画面で発行する（従業員の役割だけの人は人事・労務も発行できる。AC-K75）
 * 勤務形態の列は最初の勤務形態。適用日つきの変更は画面で行い、CSVでは変えない
 * 基準日ごとの出勤率は、休暇の画面で入れ、CSVでは変えない
 */
export function importEmployees(
  dependencies: Dependencies,
  actor: Employee,
  csv: string,
) {
  const current = dependencies.repositories.employees.list();
  const existing = new Set(current.map(({ id }) => id));
  // CSVに無い代理承認者の期間（AC-D28）と、勤務形態の変更の履歴と、副業・兼業とほかの会社の時間の申告と社会保険に入っていない短時間の人の印と有期の契約と運転の業務と災害の復旧と復興の業務と休日の曜日と18歳になる日の設定と、子の看護等休暇と介護休暇の対象の人数と、休業と休職の期間と、基準日ごとの出勤率と、1時間あたりの賃金は、今のまま残す（AC-H16、AC-H18、AC-H19、AC-H20）
  const incoming = parseEmployeeCsv(csv).map((employee) => {
    const before = current.find(({ id }) => id === employee.id);
    return {
      ...employee,
      workStyleChanges: before?.workStyleChanges,
      // 前もって入れた異動はCSVに無いので、今のまま残す（要件 H-06）
      transfer: before?.transfer,
      // 代理承認者を変えない時だけ、期間を残す。CSVで代理承認者を変えた時は、前の人の期間を引き継がない
      delegatePeriod:
        before?.delegateId === employee.delegateId
          ? before?.delegatePeriod
          : undefined,
      secondJob: before?.secondJob,
      driver: before?.driver,
      driverVehicle: before?.driverVehicle,
      shortTimeUninsured: before?.shortTimeUninsured,
      fixedTermContract: before?.fixedTermContract,
      otherEmployerHours: before?.otherEmployerHours,
      disasterRecoveryPeriods: before?.disasterRecoveryPeriods,
      holidayWeekdays: before?.holidayWeekdays,
      adultDate: before?.adultDate,
      hourlyWage: before?.hourlyWage,
      childCareCount: before?.childCareCount,
      familyCareCount: before?.familyCareCount,
      absencePeriods: before?.absencePeriods,
      ...(before?.attendanceRates
        ? { attendanceRates: before.attendanceRates }
        : {}),
    };
  });
  saveEmployees(dependencies, actor, incoming);
  const updated = incoming.filter(({ id }) => existing.has(id)).length;
  return { created: incoming.length - updated, updated };
}
