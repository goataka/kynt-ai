import { StorageFullError } from "../data/collection-store";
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

/**
 * 記録を残すだけでデータを変えない操作（ログイン、ログアウト、未確定の給与向けのCSVの書き出し）の監査ログを残す
 * 保存の容量がいっぱいで残せない時も操作は止めず、残せなかったことを false で返す。画面がそれを知らせる。受け入れ基準 AC-K14
 * 容量がいっぱいの人が、ログインしてバックアップを書き出し、古いデータを消せるようにするため
 * 残せなかった記録は後から足さず、その時に知らせるだけにする。容量を空ける手順はサイトのデータを消すので、後から足しても元の監査ログにはつながらないため
 */
export function recordAuditIfRoom(
  dependencies: Dependencies,
  entry: AuditEntry,
): boolean {
  try {
    recordAudit(dependencies, entry);
    return true;
  } catch (error) {
    if (error instanceof StorageFullError) return false;
    throw error;
  }
}
