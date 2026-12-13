import type { EmployeeId } from "../domain/employee";
import type { Dependencies } from "./dependencies";

export type AuditEntry = Readonly<{
  actorId: EmployeeId;
  action: string;
  targetId: string;
  detail: string;
}>;

export function recordAudit(dependencies: Dependencies, entry: AuditEntry) {
  dependencies.repositories.auditLogs.append({
    ...entry,
    id: dependencies.createId(),
    occurredAt: dependencies.now().toISOString(),
  });
}
