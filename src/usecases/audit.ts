import type { EmployeeId } from "../domain/employee";
import type { Dependencies } from "./dependencies";

export type AuditEntry = Readonly<{
  actorId: EmployeeId;
  action: string;
  targetId: string;
  detail: string;
  before?: string | undefined;
  after?: string | undefined;
  reason?: string | undefined;
}>;

/** 監査ログを追記する。操作した人のその時の権限も残す。要件 I-01 */
export function recordAudit(dependencies: Dependencies, entry: AuditEntry) {
  const actor = dependencies.repositories.employees
    .list()
    .find(({ id }) => id === entry.actorId);
  dependencies.repositories.auditLogs.append({
    ...entry,
    actorRoles: actor?.roles ?? [],
    id: dependencies.createId(),
    occurredAt: dependencies.now().toISOString(),
  });
}
