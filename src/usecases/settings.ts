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
  settings.save({ ...settings.get(), overtimeAgreement: agreement });
  recordAudit(dependencies, {
    actorId: actor.id,
    action: "overtimeAgreementChanged",
    targetId: "company",
    detail: JSON.stringify(agreement),
  });
}
