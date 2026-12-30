import {
  deciderIdsFor,
  delegatedManagerIdOf,
  onBehalfText,
} from "../domain/approval";
import { payrollSnapshotOf } from "./payroll";
import { isMonthText, toBusinessDate } from "../domain/business-date";
import { closingPeriodOf, monthOfDate } from "../domain/closing";
import {
  flexSettlementMonthsFor,
  flexSettlementMonthsOf,
} from "../domain/flex-settlement";
import { addMonthsTo } from "../domain/overtime-agreement";
import { variablePeriodMonthsFor } from "../domain/variable-yearly";
import { unrecordedLabel } from "../domain/attendance-flags";
import {
  isEmployedDuring,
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
import { attentionByDateOf, workStyleOf } from "./timesheet";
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

/**
 * 先月（今日が入る月の前の月）と、締めの段階が before の人。月が変わると今月の画面が開くので、先月が残っていることを知らせるのに使う。AC-K93
 * 使い始める前の月と、その月に在籍していない人は数えない
 */
export function previousMonthLeftOf(
  dependencies: Dependencies,
  employees: readonly Employee[],
  before: readonly CloseStage[],
) {
  const { closingDay, startedOn } = dependencies.repositories.settings.get();
  const month = addMonthsTo(currentMonthOf(dependencies), -1);
  const period = closingPeriodOf(month, closingDay);
  const used = startedOn === undefined || startedOn <= period.last;
  return {
    month,
    employeeIds: used
      ? employees
          .filter((employee) => isEmployedDuring(employee, period))
          .map(({ id }) => id)
          .filter((id) =>
            before.includes(closeStageOf(dependencies, id, month)),
          )
      : [],
  };
}

/** 上長が差し戻して未確定に戻った月か。差し戻した人、日時、本人に伝えることを返す。新-89、AC-G26 */
export function sentBackOf(
  dependencies: Dependencies,
  employeeId: EmployeeId,
  month: string,
) {
  const close = dependencies.repositories.monthlyCloses.find(employeeId, month);
  return close?.stage === CloseStage.open && close.sendBackComment !== undefined
    ? {
        by: close.updatedBy,
        at: close.updatedAt,
        comment: close.sendBackComment,
      }
    : undefined;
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

/**
 * 確定や承認をした月の中身が変わった時に、未確定に戻す。本人の確定と上長の承認を、変わった後の中身でやり直す
 * 締めた月は assertNotClosed で変更を断るので、ここには来ない。不具合 D-047、受け入れ基準 AC-G17
 */
export function reopenChangedMonths(
  dependencies: Dependencies,
  actorId: EmployeeId,
  employeeId: EmployeeId,
  dates: readonly string[],
  /** 監査ログの詳しさ。省くと、変わった日を並べる */
  detail?: string,
) {
  const { repositories } = dependencies;
  const { closingDay } = repositories.settings.get();
  const months = [
    ...new Set(dates.map((date) => monthOfDate(date, closingDay))),
  ];
  months.forEach((month) => {
    const current = closeStageOf(dependencies, employeeId, month);
    if (current !== CloseStage.confirmed && current !== CloseStage.approved) {
      return;
    }
    const changed = dates
      .filter((date) => monthOfDate(date, closingDay) === month)
      .toSorted();
    repositories.monthlyCloses.save({
      id: monthlyCloseIdOf(employeeId, month),
      employeeId,
      month,
      stage: CloseStage.open,
      updatedAt: dependencies.now().toISOString(),
      updatedBy: actorId,
    });
    recordAudit(dependencies, {
      actorId,
      action: "monthlyClose.changedAfterConfirm",
      targetId: monthlyCloseIdOf(employeeId, month),
      detail: detail ?? `${changed.join("、")}の勤務が変わった`,
      before: closeStageLabels[current],
      after: closeStageLabels[CloseStage.open],
      reason: "確定の後に中身が変わったため、確定と承認をやり直す",
    });
  });
}

/**
 * 確定か承認の済んだ月の数。保存の前と後で比べ、未確定に戻した月の数を、保存したその場で知らせるのに使う（AC-G17）
 */
export function confirmedMonthCountOf(dependencies: Dependencies) {
  return dependencies.repositories.monthlyCloses
    .list()
    .filter(
      ({ stage }) =>
        stage === CloseStage.confirmed || stage === CloseStage.approved,
    ).length;
}

/** 保存で未確定に戻した月の数を伝える文。戻していなければ空 */
export function reopenedNoticeOf(before: number, after: number) {
  const count = before - after;
  return count > 0
    ? `確定や承認をした月のうち${count}件を未確定に戻しました。本人の確定と上長の承認をやり直してください。`
    : "";
}

/**
 * 確定や承認をした、その人のすべての月を未確定に戻す。勤務形態や従業員の情報など、月を問わず計算に関わる決まりが変わった時に使う
 * 締めた月は戻さない。締めた月を変える変更を断るかは、呼ぶ側の確かめによる（断っていない変更があることは不具合 D-059）。不具合 D-057、受け入れ基準 AC-G17
 */
export function reopenConfirmedMonths(
  dependencies: Dependencies,
  actorId: EmployeeId,
  employeeId: EmployeeId,
  detail: string,
) {
  const { repositories } = dependencies;
  const { closingDay } = repositories.settings.get();
  const dates = repositories.monthlyCloses
    .list()
    .filter(
      (close) =>
        close.employeeId === employeeId &&
        (close.stage === CloseStage.confirmed ||
          close.stage === CloseStage.approved),
    )
    .map(({ month }) => closingPeriodOf(month, closingDay).first);
  reopenChangedMonths(dependencies, actorId, employeeId, dates, detail);
}

const isHr = (actor: Employee) =>
  actor.roles.includes("hr") || actor.roles.includes("admin");

/**
 * 月の確定を承認できる人。申請の承認とそろえる（deciderIdsFor）。上長と、上長の代理承認者。退職日を過ぎた人は数えない
 * 上長がいない人（E001 のように上長の無い人）と、上長も代理承認者も退職した人は、人事・労務かシステム管理者が承認する。本人は除く。要件 G-01、受け入れ基準 AC-G01、AC-D18
 */
export const closeApproverIdsFor = deciderIdsFor;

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
  /** 締めの解除では必須。差し戻しでは、本人に伝えること（任意） */
  reason?: string | undefined;
  /** closeWarningsOf の知らせを見て、そのまま進めるか。知らせがある時は true が要る。AC-G12 */
  warningsAccepted?: boolean | undefined;
}>;

/** 確定、承認、締めは、先に進める操作。期間の途中や、要確認の日がある時は、知らせを見てから進める */
const forwardActions: readonly CloseAction[] = [
  CloseAction.confirm,
  CloseAction.approve,
  CloseAction.close,
];

/** 知らせを見ないまま進めようとした。画面は closeWarningsOf の知らせを出して、進めるかを聞く */
export class CloseWarningError extends CloseRuleError {}

/**
 * 確定、承認、締めの前に見せる知らせ。無ければ空
 * - 期間がまだ終わっていない月：この後の打刻や申請が、締めを解除するまで入らない
 * - 要確認の日（記録なし、打刻漏れなど）がある月：直さないまま給与の集計に使われる
 * 不具合 D-026。月の途中で退職する人など、期間の途中で締める場面があるため、止めずに知らせる
 */
export function closeWarningsOf(
  dependencies: Dependencies,
  employeeId: EmployeeId,
  month: string,
  action: CloseAction,
): string[] {
  if (!forwardActions.includes(action)) return [];
  const employee = dependencies.repositories.employees
    .list()
    .find(({ id }) => id === employeeId);
  if (employee === undefined) return [];
  const today = toBusinessDate(dependencies.now());
  const { closingDay } = dependencies.repositories.settings.get();
  const { last } = closingPeriodOf(month, closingDay);
  const warnings: string[] = [];
  if (today < last) {
    warnings.push(
      `${month}分の期間は${last}までで、まだ終わっていません。${
        action === CloseAction.close
          ? "締めると、この後の打刻や申請の分は、締めを解除するまで月の合計に入りません。"
          : `${actionLabels[action]}の後に打刻や申請で中身が変わると、未確定に戻り、確定と承認をやり直します。`
      }`,
    );
  }
  const attention = [
    ...attentionByDateOf(dependencies, employee, month).values(),
  ];
  if (attention.length > 0) {
    const unrecorded = attention.filter((flags) =>
      flags.includes(unrecordedLabel),
    ).length;
    warnings.push(
      `勤務表に「要確認」の日が${attention.length}日あります（うち${unrecordedLabel}${unrecorded}日）。打刻修正や申請で直してから${actionLabels[action]}することをおすすめします。`,
    );
  }
  return warnings;
}

/**
 * 承認と締めで、直さないまま通る要確認の日の数。本人の確定は、知らせを見て進めるだけにする
 * 上長と人事・労務が、なぜ直さずに進めたかを後で追えるようにする。新-46、AC-G19
 */
export function attentionDaysToPass(
  dependencies: Dependencies,
  input: Pick<CloseInput, "action" | "employeeId" | "month">,
) {
  if (
    input.action !== CloseAction.approve &&
    input.action !== CloseAction.close
  ) {
    return 0;
  }
  const employee = dependencies.repositories.employees
    .list()
    .find(({ id }) => id === input.employeeId);
  if (employee === undefined) return 0;
  return attentionByDateOf(dependencies, employee, input.month).size;
}

/** 清算期間が1か月を超えるフレックスの人の、その月を含む清算期間の月。1か月の人は undefined */
function settlementMonthsOf(dependencies: Dependencies, input: CloseInput) {
  const employee = dependencies.repositories.employees
    .list()
    .find(({ id }) => id === input.employeeId);
  if (!employee) return undefined;
  const { closingDay } = dependencies.repositories.settings.get();
  const style = workStyleOf(
    dependencies,
    employee,
    closingPeriodOf(input.month, closingDay).first,
  );
  // 1年単位の変形の対象期間も、最後の月に前の月までの時間から総枠を数えるので、同じに扱う。AC-B35
  const months =
    flexSettlementMonthsOf(style) > 1
      ? flexSettlementMonthsFor(style, input.month)
      : variablePeriodMonthsFor(style, input.month);
  if (months.length <= 1) return undefined;
  // 入社の前に終わる月は、清算期間に入れない（在籍した期間で清算する。AC-B31、AC-B35）
  return months.filter(
    (month) => closingPeriodOf(month, closingDay).last >= employee.hireDate,
  );
}

/**
 * 清算期間が1か月を超えるフレックスと1年単位の変形で、同じ期間の前の月が締まっていない時は、その月を締めない
 * 締めた月の法定外が、前の月の直しで後から変わらないようにする。要件 B-08、AC-B30
 */
function rejectCloseAfterOpenSettlement(
  dependencies: Dependencies,
  input: CloseInput,
) {
  const months = settlementMonthsOf(dependencies, input) ?? [];
  const openEarlier = months.filter(
    (month) =>
      month < input.month &&
      closeStageOf(dependencies, input.employeeId, month) !== CloseStage.closed,
  );
  if (openEarlier.length > 0) {
    throw new CloseRuleError(
      `同じ清算期間（1年単位の変形は対象期間）の前の月（${openEarlier.join("、")}分）を締めていないため、${input.month}分は締められません。最後の月の法定外は前の月の時間から数えるので、前の月から順に締めてください。`,
    );
  }
}

/**
 * 清算期間が1か月を超えるフレックスと1年単位の変形で、同じ期間の後の月が締まっている時は、前の月の締めを解除しない
 * 最後の月の法定外は前の月の時間から計算するため、前の月を直すと締めた月の数字が変わる。要件 B-08、AC-B30
 */
function rejectReopenBeforeClosedSettlement(
  dependencies: Dependencies,
  input: CloseInput,
) {
  const months = settlementMonthsOf(dependencies, input) ?? [];
  const closedLater = months.filter(
    (month) =>
      month > input.month &&
      closeStageOf(dependencies, input.employeeId, month) === CloseStage.closed,
  );
  if (closedLater.length > 0) {
    throw new CloseRuleError(
      `同じ清算期間（1年単位の変形は対象期間）の後の月（${closedLater.join("、")}分）を締めているため、${input.month}分の締めは解除できません。最後の月の法定外は前の月の時間から数えるので、先に後の月の締めを解除してください。`,
    );
  }
}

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
  const target = employees.find(({ id }) => id === input.employeeId);
  if (target === undefined) {
    throw new CloseRuleError("その従業員が見つかりません。");
  }
  // 無い月を受け付けない。不具合 D-052
  if (!isMonthText(input.month)) {
    throw new CloseRuleError("月は、年-月の正しい月で入れてください。");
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
  // 期間が始まっていない先の月は、確定も承認も締めもできない。D-026
  if (
    forwardActions.includes(input.action) &&
    input.month > currentMonthOf(dependencies)
  ) {
    throw new CloseRuleError(
      `${input.month}分は、まだ期間が始まっていないため${actionLabels[input.action]}できません。`,
    );
  }
  if (
    !input.warningsAccepted &&
    closeWarningsOf(dependencies, input.employeeId, input.month, input.action)
      .length > 0
  ) {
    throw new CloseWarningError(
      `${actionLabels[input.action]}の前に、確かめてほしいことがあります。`,
    );
  }
  // 要確認の日を残したまま承認や締めで進める時は、理由を書いてもらい、監査ログに残す。新-46、AC-G19
  const attentionDays = attentionDaysToPass(dependencies, input);
  if (attentionDays > 0 && reason === "") {
    throw withField(
      new CloseRuleError(
        `勤務表に「要確認」の日が${attentionDays}日あります。直さないまま${actionLabels[input.action]}を進める理由を書いてください。`,
      ),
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
  if (input.action === CloseAction.reopen) {
    rejectReopenBeforeClosedSettlement(dependencies, input);
  }
  if (input.action === CloseAction.close) {
    rejectCloseAfterOpenSettlement(dependencies, input);
  }
  // 欠勤の数え方は、未確定から確定した時に今の数え方にし、承認と締めと締めの解除に引き継ぐ（新-77、AC-A17）
  const absenceRule =
    from === CloseStage.open
      ? "decided"
      : repositories.monthlyCloses.find(input.employeeId, input.month)
          ?.absenceRule;
  repositories.monthlyCloses.save({
    id: monthlyCloseIdOf(input.employeeId, input.month),
    employeeId: input.employeeId,
    month: input.month,
    stage: to,
    updatedAt: dependencies.now().toISOString(),
    updatedBy: actor.id,
    ...(to !== CloseStage.open && absenceRule !== undefined && { absenceRule }),
    ...(input.action === CloseAction.sendBack && { sendBackComment: reason }),
    // 締めた月の割増の分が、後の賃金の変更で変わらないよう、締めた時の賃金を残す（D-059）
    ...(to === CloseStage.closed && {
      hourlyWage: target.hourlyWage ?? null,
      // 締めた時の給与向けの集計を残し、締めた月はこの値で出す。計算を直しても締めた月の値が変わらない（新-72、AC-G23）
      payroll: payrollSnapshotOf(dependencies, target, input.month),
    }),
  });
  recordAudit(dependencies, {
    actorId: actor.id,
    action: `monthlyClose.${input.action}`,
    targetId: monthlyCloseIdOf(input.employeeId, input.month),
    detail: reason,
    before: closeStageLabels[from],
    after: closeStageLabels[to],
    // 代理承認者が月の確定を承認したなら、代理と分かるよう理由に添える。D-053
    reason:
      [
        attentionDays > 0
          ? `要確認の日が${attentionDays}日あるまま進めた：${reason}`
          : reason,
        input.action === CloseAction.approve ||
        input.action === CloseAction.sendBack
          ? onBehalfText(
              delegatedManagerIdOf(
                input.employeeId,
                actor.id,
                employees,
                today,
              ),
              input.action === CloseAction.sendBack ? "差し戻し" : "承認",
            )
          : "",
      ]
        .filter((text) => text !== "")
        .join("。") || undefined,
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
