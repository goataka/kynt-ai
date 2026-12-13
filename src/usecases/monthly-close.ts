import { approverIdsFor } from "../domain/approval";
import { toBusinessDate } from "../domain/business-date";
import { monthOfDate } from "../domain/closing";
import {
  hasRetiredBy,
  type Employee,
  type EmployeeId,
} from "../domain/employee";
import {
  CloseAction,
  closeStageLabels,
  closeTransitions,
  CloseStage,
  monthlyCloseIdOf,
} from "../domain/monthly-close";
import { actorOf } from "./actor";
import { recordAudit } from "./audit";
import type { Dependencies } from "./dependencies";
import { withField } from "./input-field";

export class CloseRuleError extends Error {}

/**
 * 今日が入る月の分。暦の月ではなく、締め日に合わせた期間で決める
 * 締め日が20日なら、12月21日は1月分。要件 G-04、受け入れ基準 AC-G07
 */
export function currentMonthOf(dependencies: Dependencies) {
  const { closingDay } = dependencies.repositories.settings.get();
  return monthOfDate(toBusinessDate(dependencies.now()), closingDay);
}

/** その人のその月の締めの段階。記録が無ければ未確定 */
export function closeStageOf(
  dependencies: Dependencies,
  employeeId: EmployeeId,
  month: string,
): CloseStage {
  return (
    dependencies.repositories.monthlyCloses.find(employeeId, month)?.stage ??
    CloseStage.open
  );
}

/** その日が、その人の締めた月に入るか。要件 G-02 */
export function isClosedOn(
  dependencies: Dependencies,
  employeeId: EmployeeId,
  date: string,
) {
  const { closingDay } = dependencies.repositories.settings.get();
  return (
    closeStageOf(dependencies, employeeId, monthOfDate(date, closingDay)) ===
    CloseStage.closed
  );
}

/** 締めた月を変えようとした時に断る。要件 G-02、受け入れ基準 AC-G02 */
export function assertNotClosed(
  dependencies: Dependencies,
  employeeId: EmployeeId,
  date: string,
) {
  if (isClosedOn(dependencies, employeeId, date)) {
    throw new CloseRuleError(
      `${date}は締めた月に入るので、変えられません。人事・労務に締めの解除を頼んでください。`,
    );
  }
}

const isHr = (actor: Employee) =>
  actor.roles.includes("hr") || actor.roles.includes("admin");

/**
 * 月の確定を承認できる人。上長と、上長の代理承認者。退職日を過ぎた人は数えない
 * 上長がいない人（E001 のように上長の無い人）と、上長も代理承認者も退職した人は、人事・労務かシステム管理者が承認する。本人は除く。要件 G-01、受け入れ基準 AC-G01、AC-D18
 * 暫定：記録を守る側として、上長がいない人の締めが止まらないようにする。申請の承認（D-04）は変えない
 */
export function closeApproverIdsFor(
  employeeId: EmployeeId,
  employees: readonly Employee[],
  today: string,
): readonly EmployeeId[] {
  const approvers = approverIdsFor(employeeId, employees, today);
  if (approvers.length > 0) return approvers;
  return employees
    .filter((e) => e.id !== employeeId && isHr(e) && !hasRetiredBy(e, today))
    .map(({ id }) => id);
}

/** その人が、誰かの月の確定を承認できるか。承認のタブを出すかに使う */
export function canApproveAnyClose(
  actor: Employee,
  employees: readonly Employee[],
  today: string,
) {
  return employees.some(({ id }) =>
    canDoCloseAction(CloseAction.approve, actor, id, employees, today),
  );
}

/** その操作をしてよい人か */
export function canDoCloseAction(
  action: CloseAction,
  actor: Employee,
  employeeId: EmployeeId,
  employees: readonly Employee[],
  today: string,
) {
  switch (action) {
    case CloseAction.confirm:
      return actor.id === employeeId;
    case CloseAction.approve:
    case CloseAction.sendBack:
      return (
        actor.id !== employeeId &&
        closeApproverIdsFor(employeeId, employees, today).includes(actor.id)
      );
    case CloseAction.close:
    case CloseAction.reopen:
      return isHr(actor);
  }
}

const actionLabels: Readonly<Record<CloseAction, string>> = {
  confirm: "確定",
  approve: "承認",
  sendBack: "差し戻し",
  close: "締め",
  reopen: "締めの解除",
};

export type CloseInput = Readonly<{
  action: CloseAction;
  employeeId: EmployeeId;
  month: string;
  /** 締めの解除では必須 */
  reason?: string | undefined;
}>;

/**
 * 月の締めを1段階進める、または戻す。順番は飛ばせない。要件 G-01、G-02
 * 受け入れ基準 AC-G01、AC-G03
 */
export function changeCloseStage(
  dependencies: Dependencies,
  given: Employee,
  input: CloseInput,
) {
  const { repositories } = dependencies;
  // 権限は、保存されている操作する人で確かめる。要件 J-01
  const actor = actorOf(dependencies, given.id, actionLabels[input.action]);
  const employees = repositories.employees.list();
  if (!employees.some(({ id }) => id === input.employeeId)) {
    throw new CloseRuleError("その従業員が見つかりません。");
  }
  const today = toBusinessDate(dependencies.now());
  if (
    !canDoCloseAction(input.action, actor, input.employeeId, employees, today)
  ) {
    throw new CloseRuleError(
      `${actionLabels[input.action]}をする権限がありません。`,
    );
  }
  const reason = input.reason?.trim() ?? "";
  if (input.action === CloseAction.reopen && reason === "") {
    throw withField(
      new CloseRuleError("締めを解除する理由を書いてください。"),
      "reason",
    );
  }
  const { from, to } = closeTransitions[input.action];
  const current = closeStageOf(dependencies, input.employeeId, input.month);
  if (current !== from) {
    throw new CloseRuleError(
      `今は「${closeStageLabels[current]}」なので、${actionLabels[input.action]}はできません。「${closeStageLabels[from]}」の時にできます。`,
    );
  }
  repositories.monthlyCloses.save({
    id: monthlyCloseIdOf(input.employeeId, input.month),
    employeeId: input.employeeId,
    month: input.month,
    stage: to,
    updatedAt: dependencies.now().toISOString(),
    updatedBy: actor.id,
  });
  recordAudit(dependencies, {
    actorId: actor.id,
    action: `monthlyClose.${input.action}`,
    targetId: monthlyCloseIdOf(input.employeeId, input.month),
    detail: reason,
    before: closeStageLabels[from],
    after: closeStageLabels[to],
    reason,
  });
}

/** 承認する人（上長、代理承認者、上長がいない人の時は人事・労務かシステム管理者）が待っている、確定した月。月の順 */
export function closesAwaitingApproval(
  dependencies: Dependencies,
  approver: Employee,
) {
  const employees = dependencies.repositories.employees.list();
  const today = toBusinessDate(dependencies.now());
  return dependencies.repositories.monthlyCloses
    .list()
    .filter(
      (close) =>
        close.stage === CloseStage.confirmed &&
        canDoCloseAction(
          CloseAction.approve,
          approver,
          close.employeeId,
          employees,
          today,
        ),
    )
    .toSorted((a, b) =>
      `${a.month}${a.employeeId}`.localeCompare(`${b.month}${b.employeeId}`),
    );
}
