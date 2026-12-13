import { closingDayProblemOf } from "../domain/closing";
import type { Employee } from "../domain/employee";
import {
  agreementProblemsOf,
  type OvertimeAgreement,
} from "../domain/overtime-agreement";
import { recordAudit } from "./audit";
import type { Dependencies } from "./dependencies";

export class SettingsRuleError extends Error {}

/** 36協定の内容を登録する。人事・労務とシステム管理者だけができる。要件 F-01 */
export function saveOvertimeAgreement(
  dependencies: Dependencies,
  actor: Employee,
  agreement: OvertimeAgreement,
) {
  if (!actor.roles.includes("hr") && !actor.roles.includes("admin")) {
    throw new SettingsRuleError(
      "36協定を登録できるのは、人事・労務とシステム管理者です。",
    );
  }
  const problems = agreementProblemsOf(agreement);
  if (problems.length > 0) throw new SettingsRuleError(problems.join(""));
  const { settings } = dependencies.repositories;
  const before = settings.get().overtimeAgreement;
  settings.save({ ...settings.get(), overtimeAgreement: agreement });
  recordAudit(dependencies, {
    actorId: actor.id,
    action: "overtimeAgreementChanged",
    targetId: "company",
    detail: JSON.stringify(agreement),
    before: JSON.stringify(before),
    after: JSON.stringify(agreement),
  });
}

/** 締め日を決める。無い時は月末締め。人事・労務とシステム管理者だけができる。要件 G-04 */
export function saveClosingDay(
  dependencies: Dependencies,
  actor: Employee,
  closingDay: number | undefined,
) {
  if (!actor.roles.includes("hr") && !actor.roles.includes("admin")) {
    throw new SettingsRuleError(
      "締め日を決められるのは、人事・労務とシステム管理者です。",
    );
  }
  const problem = closingDayProblemOf(closingDay);
  if (problem) throw new SettingsRuleError(problem);
  const { settings } = dependencies.repositories;
  const labelOf = (day: number | undefined) =>
    day === undefined ? "月末" : `${day}日`;
  const before = settings.get().closingDay;
  settings.save({ ...settings.get(), closingDay });
  recordAudit(dependencies, {
    actorId: actor.id,
    action: "closingDayChanged",
    targetId: "company",
    detail: labelOf(closingDay),
    before: labelOf(before),
    after: labelOf(closingDay),
  });
}
