import { verifyAuditChain } from "../domain/audit-chain";
import { auditActionLabelOf, type AuditLog } from "../domain/audit-log";
import { toBusinessDate, toBusinessTime } from "../domain/business-date";
import type { Employee, EmployeeId } from "../domain/employee";
import { requestKindLabels, type AttendanceRequest } from "../domain/request";
import { roleLabels } from "../domain/role";
import { isRuleChange } from "../domain/rule-change";
import { actorOf } from "./actor";
import { recordAudit } from "./audit";
import { toCsv } from "./csv";
import type { Dependencies } from "./dependencies";

export class AuditViewRuleError extends Error {}

/** 監査ログを見られる人。監査とシステム管理者。要件 I-03、J-01 */
export const canSeeAuditLogs = (user: Employee) =>
  user.roles.includes("auditor") || user.roles.includes("admin");

/** 監査ログの検索の条件。日付は日本の日付で、両端を含む */
export type AuditQuery = Readonly<{
  from?: string | undefined;
  to?: string | undefined;
  actorId?: EmployeeId | undefined;
  /** 会社のルールの変更（36協定、締め日、休日、休暇の種類、勤務形態）だけにする。要件 I-07 */
  ruleChangesOnly?: boolean | undefined;
}>;

/** 監査ログを期間と人で探す。新しい順で、同じ時刻は後に残したものが先。要件 I-03、受け入れ基準 AC-I02 */
export function searchAuditLogs(
  dependencies: Dependencies,
  given: Employee,
  query: AuditQuery,
): AuditLog[] {
  const viewer = actorOf(dependencies, given.id, "監査ログを検索");
  if (!canSeeAuditLogs(viewer)) {
    throw new AuditViewRuleError(
      "監査ログを見られるのは、監査とシステム管理者です。",
    );
  }
  return dependencies.repositories.auditLogs
    .list()
    .filter((log) => {
      const date = toBusinessDate(log.occurredAt);
      return (
        (query.from === undefined || query.from === "" || date >= query.from) &&
        (query.to === undefined || query.to === "" || date <= query.to) &&
        (query.actorId === undefined ||
          query.actorId === "" ||
          log.actorId === query.actorId) &&
        (query.ruleChangesOnly !== true || isRuleChange(log.action))
      );
    })
    .toReversed()
    .toSorted((a, b) => b.occurredAt.localeCompare(a.occurredAt));
}

/** 番号でない対象の名前。英語の値を画面とCSVに出さない。不具合 D-034 */
const targetNames: Readonly<Record<string, string>> = {
  company: "会社の設定",
  auditLogs: "監査ログ",
  data: "すべてのデータ",
};

/**
 * 対象を読める名前にする。申請は申請した人、種類、日付で、打刻は「打刻」と出す（中身は詳細の欄）
 * もとの番号はCSVの「対象の番号」に残す。要件 I-03、受け入れ基準 AC-I04、不具合 D-034
 */
export function auditTargetLabelOf(
  log: AuditLog,
  requests: readonly AttendanceRequest[],
) {
  const named = targetNames[log.targetId];
  if (named !== undefined) return named;
  if (log.action === "punch") return "打刻";
  const request = requests.find(({ id }) => id === log.targetId);
  if (request !== undefined) {
    return `申請（${request.applicantId} ${requestKindLabels[request.kind]} ${request.targetDate}）`;
  }
  return log.targetId;
}

/** 画面とCSVに出す、1行の値 */
export function auditRowOf(
  log: AuditLog,
  employees: readonly Employee[],
  requests: readonly AttendanceRequest[] = [],
) {
  return {
    occurredAt: `${toBusinessDate(log.occurredAt)} ${toBusinessTime(log.occurredAt)}`,
    actorId: log.actorId,
    actorName: employees.find(({ id }) => id === log.actorId)?.name ?? "",
    roles: (log.actorRoles ?? []).map((r) => roleLabels[r]).join("、"),
    action: auditActionLabelOf(log.action),
    targetId: auditTargetLabelOf(log, requests),
    before: log.before ?? "",
    after: log.after ?? "",
    reason: log.reason ?? "",
    detail: log.detail,
  };
}

export type AuditRow = ReturnType<typeof auditRowOf>;

export const auditColumns: readonly (readonly [string, keyof AuditRow])[] = [
  ["日時", "occurredAt"],
  ["操作した人", "actorId"],
  ["氏名", "actorName"],
  ["権限", "roles"],
  ["操作", "action"],
  ["対象", "targetId"],
  ["変更前", "before"],
  ["変更後", "after"],
  ["理由", "reason"],
  ["詳細", "detail"],
];

/**
 * 監査ログのCSV。受け入れ基準 AC-I02
 * 最後の列に記録の印を出す。書き出したCSVを控えておくと、後で印を比べられる。要件 I-06
 */
export function toAuditCsv(
  logs: readonly AuditLog[],
  employees: readonly Employee[],
  requests: readonly AttendanceRequest[] = [],
) {
  return toCsv([
    [...auditColumns.map(([label]) => label), "対象の番号", "印"],
    ...logs.map((log) => {
      const row = auditRowOf(log, employees, requests);
      return [
        ...auditColumns.map(([, key]) => row[key]),
        log.targetId,
        log.hash ?? "",
      ];
    }),
  ]);
}

/**
 * 監査ログの書き換えと削除の跡を確かめる。監査とシステム管理者。要件 I-06、受け入れ基準 AC-I06
 * 確かめたことと、その時の最後の印も監査ログに残す。後で最後の記録が消された時に、控えと比べられるようにする
 */
export function verifyAuditLogs(dependencies: Dependencies, given: Employee) {
  const viewer = actorOf(dependencies, given.id, "監査ログを確かめ");
  if (!canSeeAuditLogs(viewer)) {
    throw new AuditViewRuleError(
      "監査ログを確かめられるのは、監査とシステム管理者です。",
    );
  }
  const report = verifyAuditChain(dependencies.repositories.auditLogs.list());
  recordAudit(dependencies, {
    actorId: viewer.id,
    action: "auditLog.verify",
    targetId: "auditLogs",
    detail: `${report.totalCount}件を確かめた。跡があった記録 ${report.problems.length}件、印を入れる前の記録 ${report.legacyCount}件`,
    after: report.lastHash,
  });
  return report;
}
