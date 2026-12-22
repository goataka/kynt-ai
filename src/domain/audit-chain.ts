import type { AuditLog } from "./audit-log";
import { sha256Hex } from "./sha256";

/**
 * 監査ログの書き換えと削除を見つける印。要件 I-06
 * 記録ごとに、中身と1つ前の記録の印から SHA-256 の印を作り、記録をつなぐ
 * 中身を変えると印が合わず、途中の記録を消すと次の記録がつながる先を失う
 * LocalStorage の間は、印を作り直されると見つけられない。サーバーに置いた時（K-08）に、印をサーバーでも持つ
 */

/** 印を求める中身。欄の順は変えない。変えると前の記録の印が合わなくなる */
export function auditHashOf(log: AuditLog): string {
  return sha256Hex(
    JSON.stringify([
      log.id,
      log.actorId,
      log.actorRoles ?? null,
      log.action,
      log.targetId,
      log.occurredAt,
      log.detail,
      log.before ?? null,
      log.after ?? null,
      log.reason ?? null,
      log.importedAuditLogs ?? null,
      log.previousHash ?? "",
    ]),
  );
}

/** 足す記録に、1つ前の記録の印と自分の印を付ける */
export function chainAuditLog(
  previous: AuditLog | undefined,
  log: AuditLog,
): AuditLog {
  const linked = { ...log, previousHash: previous?.hash ?? "" };
  return { ...linked, hash: auditHashOf(linked) };
}

export const AuditChainProblemKind = {
  /** 中身が印と合わない */
  edited: "edited",
  /** つながる先の記録が、前に無い。消したか、並べ替えた */
  missingPrevious: "missingPrevious",
  /** 印を入れた後の記録に、印が無い */
  missingHash: "missingHash",
  /** つながりの始まりが、データの読み込みで足した記録の外にある */
  unexplainedStart: "unexplainedStart",
} as const;
export type AuditChainProblemKind =
  (typeof AuditChainProblemKind)[keyof typeof AuditChainProblemKind];

export const auditChainProblemLabels: Readonly<
  Record<AuditChainProblemKind, string>
> = {
  edited: "中身が書き換えられています",
  missingPrevious: "1つ前の記録が見つかりません（消したか並べ替えた）",
  missingHash: "印がありません",
  unexplainedStart: "読み込み以外の所で、つながりが始まっています",
};

export type AuditChainProblem = Readonly<{
  /** 保存の順で、1から数えた番号 */
  position: number;
  log: AuditLog;
  kind: AuditChainProblemKind;
}>;

export type AuditChainReport = Readonly<{
  /** 確かめた記録の件数 */
  totalCount: number;
  /** 印を入れる前の記録の件数。確かめられない */
  legacyCount: number;
  problems: readonly AuditChainProblem[];
  /** 最後の記録の印。控えておくと、後の消し込みに気づける */
  lastHash: string;
}>;

/**
 * データの読み込みで足した記録の範囲。読み込んだ記録は、その記録の直前に、件数分まとまって入る
 * そこでは、読み込んだ元のつながりが始まってよい
 */
function importedPositionsOf(logs: readonly AuditLog[]) {
  const positions = new Set<number>();
  logs.forEach((log, index) => {
    const count = log.importedAuditLogs ?? 0;
    for (let i = Math.max(0, index - count); i < index; i++) positions.add(i);
  });
  return positions;
}

/** 監査ログを保存の順に確かめる。要件 I-06 */
export function verifyAuditChain(logs: readonly AuditLog[]): AuditChainReport {
  const imported = importedPositionsOf(logs);
  const seen = new Set<string>();
  const problems: AuditChainProblem[] = [];
  let legacyCount = 0;
  logs.forEach((log, index) => {
    const position = index + 1;
    if (log.hash === undefined) {
      // 印を入れる前の記録と、前の版の書き出しから読み込んだ記録は、印が無くても跡にしない
      if (seen.size === 0 || imported.has(index)) legacyCount += 1;
      else problems.push({ position, log, kind: "missingHash" });
      return;
    }
    if (auditHashOf(log) !== log.hash) {
      problems.push({ position, log, kind: "edited" });
    } else if (log.previousHash === "" || log.previousHash === undefined) {
      if (seen.size > 0 && !imported.has(index)) {
        problems.push({ position, log, kind: "unexplainedStart" });
      }
    } else if (!seen.has(log.previousHash)) {
      problems.push({ position, log, kind: "missingPrevious" });
    }
    seen.add(log.hash);
  });
  return {
    totalCount: logs.length,
    legacyCount,
    problems,
    lastHash: logs.findLast((log) => log.hash !== undefined)?.hash ?? "",
  };
}
