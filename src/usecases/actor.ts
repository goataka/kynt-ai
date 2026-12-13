import { toBusinessDate } from "../domain/business-date";
import {
  hasRetiredBy,
  type Employee,
  type EmployeeId,
} from "../domain/employee";
import type { Dependencies } from "./dependencies";
import { RetiredEmployeeError } from "./employment";

export class ActorRuleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ActorRuleError";
  }
}

/**
 * 操作する人を、保存されている従業員から引き直す。要件 J-01、J-03、H-01
 * 権限は、画面から渡された値でなく、操作する時点で保存されている値で確かめる
 * 見つからない人と、退職日を過ぎた人の操作は断る（受け入れ基準 AC-H03）
 */
export function actorOf(
  dependencies: Dependencies,
  actorId: EmployeeId,
  action: string,
): Employee {
  const actor = dependencies.repositories.employees
    .list()
    .find(({ id }) => id === actorId);
  if (!actor) {
    throw new ActorRuleError(
      `操作する人（${actorId}）が見つからないため、${action}できません。ログインし直してください。`,
    );
  }
  if (
    actor.retireDate !== undefined &&
    hasRetiredBy(actor, toBusinessDate(dependencies.now()))
  ) {
    throw new RetiredEmployeeError(actor.retireDate, action);
  }
  return actor;
}
