import type { CollectionStore } from "../data/collection-store";
import { importBackup } from "../data/backup";
import { loadTestData } from "../demo/test-data";
import type { Employee, EmployeeId } from "../domain/employee";
import { actorOf } from "./actor";
import type { Dependencies } from "./dependencies";

export class DataManagementError extends Error {}

/** データの読み込みと置き換えの監査ログの対象 */
const dataTargetId = "data";

/** データの読み込みと置き換えは、システム管理者だけができる。権限は保存されている値で確かめる */
function adminOf(dependencies: Dependencies, actorId: EmployeeId): Employee {
  const actor = actorOf(dependencies, actorId, "データを読み込み、置き換え");
  if (!actor.roles.includes("admin")) {
    throw new DataManagementError(
      "データの読み込みと置き換えは、システム管理者だけができます。",
    );
  }
  return actor;
}

/**
 * 監査ログを足す。操作した人と権限は、置き換える前に確かめたものを使う
 * 置き換えた後のデータに、その人がいるとは限らないため
 */
function recordDataAudit(
  dependencies: Dependencies,
  actor: Employee,
  action: string,
  detail: string,
  importedAuditLogs?: number,
) {
  dependencies.repositories.auditLogs.append({
    id: dependencies.createId(),
    actorId: actor.id,
    actorRoles: actor.roles,
    action,
    targetId: dataTargetId,
    occurredAt: dependencies.now().toISOString(),
    detail,
    // 監査ログの印を確かめる時に、読み込んだ記録の範囲に使う。要件 新-7
    ...(importedAuditLogs === undefined ? {} : { importedAuditLogs }),
  });
}

/**
 * 書き出したJSONを読み込み、今のデータを置き換える
 * それまでの監査ログは残し、読み込みも監査ログに残す。要件 I-01、I-02、AC-I03、AC-K02
 */
export function importData(
  dependencies: Dependencies,
  store: CollectionStore,
  actorId: EmployeeId,
  json: string,
) {
  const actor = adminOf(dependencies, actorId);
  const { exportedAt, addedAuditLogs } = importBackup(store, json);
  recordDataAudit(
    dependencies,
    actor,
    "data.import",
    `書き出した日時 ${exportedAt || "不明"}、足した監査ログ ${addedAuditLogs}件`,
    addedAuditLogs,
  );
}

/**
 * 今のデータを試しのデータに置き換える
 * それまでの監査ログは残し、置き換えも監査ログに残す。要件 I-01、I-02、AC-I03
 */
export async function resetToTestData(
  dependencies: Dependencies,
  store: CollectionStore,
  actorId: EmployeeId,
) {
  const actor = adminOf(dependencies, actorId);
  await loadTestData(store, dependencies.now());
  recordDataAudit(
    dependencies,
    actor,
    "data.reset",
    "試しのデータで置き換えた",
  );
}
