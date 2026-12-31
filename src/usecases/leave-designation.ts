import { isDateText, toBusinessDate } from "../domain/business-date";
import type { Employee, EmployeeId } from "../domain/employee";
import {
  annualLeaveBalance,
  annualLeaveTypeId,
  lastDayBefore,
  leaveDaysOf,
  LeaveUnit,
  requiredAnnualLeaveDays,
  type FiveDayStatus,
} from "../domain/leave";
import {
  RequestKind,
  RequestStatus,
  type AttendanceRequest,
} from "../domain/request";
import { actorOf } from "./actor";
import { recordAudit } from "./audit";
import type { Dependencies } from "./dependencies";
import {
  annualLeaveGrantsOf,
  leaveSummaryOf,
  takenLeaveOf,
  takenLeavesOf,
} from "./leave";
import { assertNotClosed, reopenChangedMonths } from "./monthly-close";
import { leaveWorkdayOf } from "./timesheet";

/**
 * 使用者の時季指定。要件 E-12、受け入れ基準 AC-E30 から AC-E32
 * 労働基準法第39条第7項、第8項、施行規則第24条の6。法令と機能の対応表の L-12
 * 年10日以上付与された人が、基準日から1年に5日取れていない時に、足りない日数だけを人事・労務が指定する
 * 本人が取った日と、承認済みや申請中の取る予定の日は5日から引く。5日に届いている人には指定できない
 * 指定は全日だけ。半日の指定は、本人の希望を聞く手続きが別に要るため、入れない（AIの判断）
 */

export class LeaveDesignationRuleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LeaveDesignationRuleError";
  }
}

export type DesignationInput = Readonly<{
  employeeId: EmployeeId;
  /** 指定する日。YYYY-MM-DD */
  date: string;
  /** 本人の意見を聞いた日。YYYY-MM-DD */
  heardOn: string;
  /** 聞いた本人の意見 */
  opinion: string;
}>;

const isDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);

const fail = (message: string): never => {
  throw new LeaveDesignationRuleError(message);
};

const requestsOf = (dependencies: Dependencies, employeeId: EmployeeId) =>
  dependencies.repositories.requests
    .list()
    .filter((r) => r.applicantId === employeeId);

/** その年の、申請中の年次有給休暇の日数。5日から引く */
function pendingDaysIn(
  dependencies: Dependencies,
  employeeId: EmployeeId,
  status: FiveDayStatus,
) {
  return requestsOf(dependencies, employeeId)
    .filter((r) => r.status === RequestStatus.pending)
    .flatMap(takenLeaveOf)
    .filter(
      (t) =>
        t.typeId === annualLeaveTypeId &&
        status.grantDate <= t.date &&
        t.date < status.deadline,
    )
    .reduce((sum, t) => sum + leaveDaysOf(t.unit), 0);
}

/**
 * 期限の来ていない年5日の、取った日、承認済みの先の日、申請中の日と、時季指定で足りない日数
 * 足りない日数は、5日からこの3つを引く。足りている時は0
 */
export function fiveDayProgressOf(
  dependencies: Dependencies,
  employee: Employee,
  today = toBusinessDate(dependencies.now()),
  summary = leaveSummaryOf(dependencies, employee, today),
) {
  return summary.fiveDays
    .filter((status) => today < status.deadline)
    .map((status) => {
      const pendingDays = pendingDaysIn(dependencies, employee.id, status);
      return {
        ...status,
        lastDay: lastDayBefore(status.deadline),
        pendingDays,
        shortage: Math.max(
          0,
          requiredAnnualLeaveDays -
            status.takenDays -
            status.plannedDays -
            pendingDays,
        ),
      };
    });
}

/**
 * 時季指定で足りない日数。年5日の義務がある付与ごとに、5日から取った日、承認済みの先の日、申請中の日を引く
 * 期限を過ぎた年と、足りている年は出さない
 */
export function designationShortagesOf(
  dependencies: Dependencies,
  employee: Employee,
) {
  return fiveDayProgressOf(dependencies, employee)
    .filter(({ shortage }) => shortage > 0)
    .map(({ grantDate, lastDay, deadline, shortage }) => ({
      grantDate,
      lastDay,
      deadline,
      shortage,
    }));
}

function validate(
  dependencies: Dependencies,
  employee: Employee,
  input: DesignationInput,
) {
  const today = toBusinessDate(dependencies.now());
  const { date, heardOn } = input;
  if (!isDate(date)) fail("指定する日を入れてください。");
  if (date <= today) {
    fail("指定する日は、明日より後の日にしてください。");
  }
  if (employee.retireDate !== undefined && date > employee.retireDate) {
    fail(`退職日（${employee.retireDate}）より後の日は指定できません。`);
  }
  if (!isDate(heardOn) || heardOn > today) {
    fail("本人の意見を聞いた日を、今日までの日で入れてください。");
  }
  if (input.opinion.trim() === "") {
    fail(
      "聞いた本人の意見を書いてください。時季を指定する時は、本人の意見を聞きます（労働基準法施行規則第24条の6）。",
    );
  }
  const year = designationShortagesOf(dependencies, employee).find(
    (s) => s.grantDate <= date && date < s.deadline,
  );
  if (!year) {
    fail(
      `${employee.id}には、その日を含む1年に、時季指定で取らせる日がありません。年10日以上付与された人で、本人が取った日と、承認済みや申請中の取る予定の日を合わせて5日に足りない年だけ指定できます。`,
    );
  }
  // 指定は全日だけ。足りないのが1日に満たない年に全日を指定すると5日を超えるため断る。第39条第8項
  if (year !== undefined && year.shortage < 1) {
    fail(
      `${employee.id}の足りない日数は${year.shortage}日で、1日に満たないため全日では指定できません。半日の指定はまだ入れていないため、本人と話して半日の休暇を申請してもらってください。`,
    );
  }
  // 年休は労働の義務のある日に取る。シフトと変形の人は割り当てのある日（D-044）
  if (!leaveWorkdayOf(dependencies, employee, date)) {
    fail(
      `${date}は${employee.id}の休日か、シフトの割り当ての無い日です。働く日を指定してください。`,
    );
  }
  const sameDay = requestsOf(dependencies, employee.id).some(
    (r) =>
      (r.kind === RequestKind.leave ||
        r.kind === RequestKind.compensatoryLeave) &&
      r.targetDate === date &&
      (r.status === RequestStatus.pending ||
        r.status === RequestStatus.approved),
  );
  if (sameDay) fail(`${date}には、もう休暇か代休、またはその申請があります。`);
  assertNotClosed(dependencies, employee.id, date);
  const { shortage } = annualLeaveBalance(
    annualLeaveGrantsOf(dependencies, employee, date),
    [
      ...takenLeavesOf(dependencies, employee.id),
      { date, typeId: annualLeaveTypeId, unit: LeaveUnit.full },
    ],
    date,
  );
  if (shortage > 0) fail("その日に使える年次有給休暇が足りません。");
}

const describe = (request: AttendanceRequest) =>
  `${request.targetDate} 年次有給休暇 全日。${request.designation?.heardOn}に聞いた本人の意見：${request.designation?.opinion}`;

/**
 * 年次有給休暇の時季を指定する。承認済みの休暇として残し、年5日と管理簿に数える
 * 人事・労務だけができる。監査ログに指定した日と本人の意見を残す。AC-E30、AC-E31、I-01
 */
export function designateLeave(
  dependencies: Dependencies,
  given: Employee,
  input: DesignationInput,
) {
  const actor = actorOf(dependencies, given.id, "年次有給休暇の時季を指定");
  if (!actor.roles.includes("hr")) {
    fail("年次有給休暇の時季を指定できるのは、人事・労務です。");
  }
  // 無い日付を受け付けない。不具合 D-052
  if (!isDateText(input.date)) {
    fail("日付は、年-月-日の正しい日付で入れてください。");
  }
  const employee = dependencies.repositories.employees
    .list()
    .find(({ id }) => id === input.employeeId);
  if (!employee) return fail(`従業員 ${input.employeeId} が見つかりません。`);
  validate(dependencies, employee, input);

  const now = dependencies.now().toISOString();
  const request: AttendanceRequest = {
    id: dependencies.createId(),
    applicantId: employee.id,
    kind: RequestKind.leave,
    targetDate: input.date,
    reason: "使用者の時季指定",
    correctedPunch: undefined,
    leave: { typeId: annualLeaveTypeId, unit: LeaveUnit.full },
    designation: {
      designatedById: actor.id,
      heardOn: input.heardOn,
      opinion: input.opinion.trim(),
    },
    status: RequestStatus.approved,
    requestedAt: now,
    deciderId: actor.id,
    decidedAt: now,
    decisionComment: "",
  };
  dependencies.repositories.requests.save(request);
  reopenChangedMonths(dependencies, actor.id, employee.id, [input.date]);
  recordAudit(dependencies, {
    actorId: actor.id,
    action: "leave.designate",
    targetId: request.id,
    detail: `${employee.id} ${input.date}`,
    after: describe(request),
  });
  return request;
}

/**
 * 時季指定と計画的付与（要件 E-15）を取り消す。本人と話して日を変える時に使う。まだ来ていない日だけ。理由が要る
 * 人事・労務だけができる。監査ログに残す。AC-E32
 */
export function withdrawDesignation(
  dependencies: Dependencies,
  given: Employee,
  requestId: string,
  reason: string,
) {
  const actor = actorOf(dependencies, given.id, "時季指定を取り消");
  if (!actor.roles.includes("hr")) {
    fail("時季指定を取り消せるのは、人事・労務です。");
  }
  const request = dependencies.repositories.requests
    .list()
    .find(({ id }) => id === requestId);
  if (
    (!request?.designation && !request?.plan) ||
    request.status !== RequestStatus.approved
  ) {
    return fail("取り消す時季指定が見つかりません。");
  }
  if (request.targetDate <= toBusinessDate(dependencies.now())) {
    fail("今日より前と今日の時季指定は取り消せません。");
  }
  if (reason.trim() === "") fail("取り消す理由を書いてください。");
  assertNotClosed(dependencies, request.applicantId, request.targetDate);
  const withdrawn: AttendanceRequest = {
    ...request,
    status: RequestStatus.withdrawn,
    decisionComment: reason.trim(),
  };
  dependencies.repositories.requests.save(withdrawn);
  reopenChangedMonths(dependencies, actor.id, request.applicantId, [
    request.targetDate,
  ]);
  recordAudit(dependencies, {
    actorId: actor.id,
    action: request.plan ? "leave.withdrawPlan" : "leave.withdrawDesignation",
    targetId: request.id,
    detail: `${request.applicantId} ${request.targetDate}`,
    before: request.plan
      ? `${request.targetDate} 年次有給休暇 全日。計画的付与（${request.plan.agreement}）`
      : describe(request),
    after: "取り消し",
    reason: reason.trim(),
  });
  return withdrawn;
}

/** 人事・労務が見る、これからの時季指定。今日より後の日だけ */
export function upcomingDesignationsOf(dependencies: Dependencies) {
  const today = toBusinessDate(dependencies.now());
  return dependencies.repositories.requests
    .list()
    .filter(
      (r) =>
        r.designation !== undefined &&
        r.status === RequestStatus.approved &&
        r.targetDate > today,
    )
    .sort((a, b) => a.targetDate.localeCompare(b.targetDate));
}
