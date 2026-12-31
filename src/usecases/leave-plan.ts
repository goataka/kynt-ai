import { isDateText, toBusinessDate } from "../domain/business-date";
import type { Employee, EmployeeId } from "../domain/employee";
import {
  annualLeaveBalance,
  annualLeaveTypeId,
  leaveDaysOf,
  LeaveUnit,
  requiredAnnualLeaveDays,
} from "../domain/leave";
import {
  RequestKind,
  RequestStatus,
  type AttendanceRequest,
} from "../domain/request";
import { actorOf } from "./actor";
import { recordAudit } from "./audit";
import type { Dependencies } from "./dependencies";
import { annualLeaveGrantsOf, takenLeavesOf } from "./leave";
import { assertNotClosed, reopenChangedMonths } from "./monthly-close";
import { leaveWorkdayOf } from "./timesheet";

/** 計画的付与の誤り。要件 E-15 */
export class LeavePlanRuleError extends Error {}

export type LeavePlanInput = Readonly<{
  employeeIds: readonly EmployeeId[];
  /** 年休を取らせる日。YYYY-MM-DD */
  date: string;
  /** 労使協定の名前や締結日 */
  agreement: string;
}>;

/** 労使協定の言葉の長さの上限 */
export const agreementMaxLength = 60;

const isDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);

const fail = (message: string): never => {
  throw new LeavePlanRuleError(message);
};

/** 付与の日から1年後の日。計画的付与の日数を数える1年の終わり（その日は含まない） */
const oneYearAfter = (date: string) =>
  `${Number(date.slice(0, 4)) + 1}${date.slice(4)}`;

/**
 * その日を含む1年に、計画的付与で取らせてよい残りの日数
 * 付与の日に持っている日数（前の年から繰り越した分を含む）から5日を引いた日数まで。5日は本人が自由に使う分として残す
 * 労働基準法第39条第6項、対応表 L-66。要件 E-15、AC-E40
 */
export function plannableDaysOf(
  dependencies: Dependencies,
  employee: Employee,
  date: string,
) {
  const grants = annualLeaveGrantsOf(dependencies, employee, date);
  const grant = grants.filter((g) => g.grantDate <= date && g.days > 0).at(-1);
  if (grant === undefined) return undefined;
  const taken = takenLeavesOf(dependencies, employee.id);
  const held = annualLeaveBalance(
    grants.filter((g) => g.grantDate <= grant.grantDate),
    taken.filter((t) => t.date < grant.grantDate),
    grant.grantDate,
  ).remaining;
  const end = oneYearAfter(grant.grantDate);
  const planned = dependencies.repositories.requests
    .list()
    .filter(
      (r) =>
        r.applicantId === employee.id &&
        r.plan !== undefined &&
        r.status === RequestStatus.approved &&
        grant.grantDate <= r.targetDate &&
        r.targetDate < end,
    )
    .reduce((sum, r) => sum + (r.leave ? leaveDaysOf(r.leave.unit) : 0), 0);
  return {
    grantDate: grant.grantDate,
    held,
    planned,
    remaining: Math.max(0, held - requiredAnnualLeaveDays - planned),
  };
}

function problemOf(
  dependencies: Dependencies,
  employee: Employee,
  date: string,
): string | undefined {
  if (employee.retireDate !== undefined && date > employee.retireDate) {
    return `退職日（${employee.retireDate}）より後です。`;
  }
  if (date < employee.hireDate) return "入社日より前です。";
  // 年休は労働の義務のある日に取る。シフトと変形の人は割り当てのある日（D-044）
  if (!leaveWorkdayOf(dependencies, employee, date)) {
    return "その日は休日か、シフトの割り当ての無い日です。";
  }
  const sameDay = dependencies.repositories.requests
    .list()
    .some(
      (r) =>
        r.applicantId === employee.id &&
        (r.kind === RequestKind.leave ||
          r.kind === RequestKind.compensatoryLeave) &&
        r.targetDate === date &&
        (r.status === RequestStatus.pending ||
          r.status === RequestStatus.approved),
    );
  if (sameDay) return "その日には、もう休暇か代休、またはその申請があります。";
  const plannable = plannableDaysOf(dependencies, employee, date);
  if (plannable === undefined || plannable.remaining < 1) {
    return `計画的付与で取らせられる日がありません。付与の日に持っている日数から、本人が自由に使う${requiredAnnualLeaveDays}日を残した分までです（労働基準法第39条第6項）。`;
  }
  const { shortage } = annualLeaveBalance(
    annualLeaveGrantsOf(dependencies, employee, date),
    [
      ...takenLeavesOf(dependencies, employee.id),
      { date, typeId: annualLeaveTypeId, unit: LeaveUnit.full },
    ],
    date,
  );
  if (shortage > 0) return "その日に使える年次有給休暇が足りません。";
  return undefined;
}

/**
 * 年次有給休暇の計画的付与。労使協定で決めた日に、選んだ人の年休を承認済みの休暇として入れる。年5日と管理簿に数える
 * 人事・労務だけができる。1人でも入れられない人がいれば、誰にも入れない。監査ログに1人ずつ残す
 * 労働基準法第39条第6項、対応表 L-66。要件 E-15、受け入れ基準 AC-E40
 */
export function planLeave(
  dependencies: Dependencies,
  given: Employee,
  input: LeavePlanInput,
) {
  const actor = actorOf(dependencies, given.id, "年次有給休暇の計画的付与を");
  if (!actor.roles.includes("hr")) {
    fail("年次有給休暇の計画的付与を入れられるのは、人事・労務です。");
  }
  const today = toBusinessDate(dependencies.now());
  const { date } = input;
  // 無い日付を受け付けない。不具合 D-052
  if (!isDateText(date)) fail("日付は、年-月-日の正しい日付で入れてください。");
  if (!isDate(date)) fail("年休を取らせる日を入れてください。");
  if (date <= today) fail("年休を取らせる日は、明日より後の日にしてください。");
  const agreement = input.agreement.trim();
  if (agreement === "") {
    fail(
      "元になった労使協定の名前か締結日を書いてください。計画的付与には労使協定が要ります（労働基準法第39条第6項）。",
    );
  }
  if (agreement.length > agreementMaxLength || /[\r\n]/.test(agreement)) {
    fail(`労使協定は、改行の無い${agreementMaxLength}文字までにしてください。`);
  }
  const ids = [...new Set(input.employeeIds)];
  if (ids.length === 0) fail("年休を取らせる人を選んでください。");
  const employees = dependencies.repositories.employees.list();
  const problems = ids.flatMap((id) => {
    const employee = employees.find((e) => e.id === id);
    if (!employee) return [`${id}：従業員が見つかりません。`];
    const problem = problemOf(dependencies, employee, date);
    return problem === undefined ? [] : [`${id}：${problem}`];
  });
  if (problems.length > 0) {
    fail(
      `次の人には入れられないため、誰にも入れていません。${problems.join(" ")}`,
    );
  }
  ids.forEach((id) => assertNotClosed(dependencies, id, date));
  const now = dependencies.now().toISOString();
  return ids.map((id) => {
    const request: AttendanceRequest = {
      id: dependencies.createId(),
      applicantId: id,
      kind: RequestKind.leave,
      targetDate: date,
      reason: "年次有給休暇の計画的付与",
      correctedPunch: undefined,
      leave: { typeId: annualLeaveTypeId, unit: LeaveUnit.full },
      plan: { plannedById: actor.id, agreement },
      status: RequestStatus.approved,
      requestedAt: now,
      deciderId: actor.id,
      decidedAt: now,
      decisionComment: "",
    };
    dependencies.repositories.requests.save(request);
    reopenChangedMonths(dependencies, actor.id, id, [date]);
    recordAudit(dependencies, {
      actorId: actor.id,
      action: "leave.plan",
      targetId: request.id,
      detail: `${id} ${date}`,
      after: `${date} 年次有給休暇 全日。計画的付与（${agreement}）`,
    });
    return request;
  });
}
