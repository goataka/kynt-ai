import type { EmployeeId } from "../domain/employee";
import type { Role } from "../domain/role";
import type { Dependencies } from "./dependencies";

export type AuditEntry = Readonly<{
  actorId: EmployeeId;
  /**
   * 操作した時点の権限。権限を変える操作では、保存の前に確かめた値を渡す
   * 渡さない時は、残す時点で保存されている値を使う
   */
  actorRoles?: readonly Role[] | undefined;
  action: string;
  targetId: string;
  detail: string;
  before?: string | undefined;
  after?: string | undefined;
  reason?: string | undefined;
}>;

/** 監査ログを追記する。操作した人のその時の権限も残す。要件 I-01、受け入れ基準 AC-I01 */
export function recordAudit(dependencies: Dependencies, entry: AuditEntry) {
  const actorRoles =
    entry.actorRoles ??
    dependencies.repositories.employees
      .list()
      .find(({ id }) => id === entry.actorId)?.roles ??
    [];
  dependencies.repositories.auditLogs.append({
    ...entry,
    actorRoles,
    id: dependencies.createId(),
    occurredAt: dependencies.now().toISOString(),
  });
}
