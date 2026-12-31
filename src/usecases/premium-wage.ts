import type { Employee, EmployeeId } from "../domain/employee";
import {
  maxHourlyWage,
  premiumAmountsOf,
  type PremiumAmounts,
} from "../domain/premium-wage";
import { CloseStage } from "../domain/monthly-close";
import { actorOf } from "./actor";
import { recordAudit } from "./audit";
import { reopenConfirmedMonths } from "./monthly-close";
import type { Dependencies } from "./dependencies";
import { canManageClosing, payrollRowsOf } from "./payroll";

/**
 * 割増賃金の割増の分の金額。要件 C-06、受け入れ基準 AC-C31 から AC-C33
 * 給与向けの集計の時間に、人事・労務が入れた1時間あたりの賃金を掛ける
 */

export class PremiumWageRuleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PremiumWageRuleError";
  }
}

const wageState = (value: number | undefined) =>
  value === undefined ? "なし" : "登録あり（額は記録しない）";

/**
 * 1時間あたりの賃金を入れる。空（undefined）で消す。今と同じ値なら、保存も記録もせず false を返す（続けて押した時に、同じ記録を重ねない）
 * 人事・労務とシステム管理者だけができる。給与の担当は割増の分を見るだけで、従業員の賃金は変えない（K-32）。監査ログに前と後を残す。AC-C33、AC-K67、I-01
 */
export function recordHourlyWage(
  dependencies: Dependencies,
  given: Employee,
  employeeId: EmployeeId,
  hourlyWage: number | undefined,
): boolean {
  const actor = actorOf(dependencies, given.id, "1時間あたりの賃金を登録");
  if (!canManageClosing(actor)) {
    throw new PremiumWageRuleError(
      "1時間あたりの賃金を入れられるのは、人事・労務とシステム管理者です。",
    );
  }
  if (
    hourlyWage !== undefined &&
    (!Number.isInteger(hourlyWage) ||
      hourlyWage < 1 ||
      hourlyWage > maxHourlyWage)
  ) {
    throw new PremiumWageRuleError(
      `1時間あたりの賃金は、1円から${maxHourlyWage}円までの整数で入れてください。`,
    );
  }
  const { employees } = dependencies.repositories;
  const employee = employees.list().find(({ id }) => id === employeeId);
  if (!employee) {
    throw new PremiumWageRuleError(`従業員 ${employeeId} が見つかりません。`);
  }
  if (employee.hourlyWage === hourlyWage) return false;
  employees.save({ ...employee, hourlyWage });
  // 賃金が変わると、確定や承認をした月の給与向けの割増の金額が変わる。未確定に戻す（D-057）
  reopenConfirmedMonths(
    dependencies,
    actor.id,
    employee.id,
    "1時間あたりの賃金が変わった",
  );
  recordAudit(dependencies, {
    actorId: actor.id,
    action: "employee.hourlyWage",
    targetId: employee.id,
    detail: `${employee.id} 1時間あたりの賃金`,
    // 賃金の額は、監査ログを見る監査の役に見せないため残さない（システム管理者は賃金を入れる役で、額も見られる）。入れたか消したかだけを残す。D-050、AC-C33
    before: wageState(employee.hourlyWage),
    after: wageState(hourlyWage),
  });
  return true;
}

export type PremiumWageRow = Readonly<{
  employeeId: string;
  name: string;
  /** その月の金額に使う賃金。締めた月は、締めた時の賃金 */
  hourlyWage: number | undefined;
  /** 今、賃金が登録されているか。締めた月では、その月の金額に使う賃金の有無と違うことがある（AC-C43） */
  registeredNow: boolean;
  /** 1時間あたりの賃金が無い人は undefined */
  amounts: PremiumAmounts | undefined;
}>;

/** その月の分の、割増の分の金額。給与向けの集計と同じ人と時間を使う */
export function premiumWageRowsOf(
  dependencies: Dependencies,
  given: Employee,
  month: string,
): PremiumWageRow[] {
  const employees = dependencies.repositories.employees.list();
  const closes = dependencies.repositories.monthlyCloses.list();
  return payrollRowsOf(dependencies, given, month).map((row) => {
    // 締めた月は、締めた時の賃金で出す。後で賃金を変えても締めた月の金額は変わらない（D-059）
    const closed = closes.find(
      (close) =>
        close.employeeId === row.employeeId &&
        close.month === month &&
        close.stage === CloseStage.closed,
    );
    const current = employees.find(
      ({ id }) => id === row.employeeId,
    )?.hourlyWage;
    const hourlyWage =
      closed?.hourlyWage === undefined
        ? current
        : (closed.hourlyWage ?? undefined);
    return {
      employeeId: row.employeeId,
      name: row.name,
      hourlyWage,
      registeredNow: current !== undefined,
      amounts:
        hourlyWage === undefined
          ? undefined
          : premiumAmountsOf(hourlyWage, {
              overtime: row.legalOvertimeMinutes - row.overSixtyHoursMinutes,
              overSixtyHours: row.overSixtyHoursMinutes,
              legalHoliday: row.legalHolidayMinutes,
              night: row.nightMinutes,
            }),
    };
  });
}
