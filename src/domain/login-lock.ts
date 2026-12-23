import type { AuditLog } from "./audit-log";

/**
 * ログインの失敗が続いた時の一時的な停止。同じ番号で、15分の間にログインの失敗が5回続くと、最後の失敗から15分ログインを止める
 * 成功したログインと、パスワードの変更や再設定（仮のパスワードの発行）の後は数え直す。止めている間の試みは数えない
 * 根拠：個人情報の保護に関するガイドライン（通則編）の技術的安全管理措置（不正アクセスの防止）、総当たりで試しの番号のパスワードを当てられる外部の Red-Teaming の指摘。
 * 回数と時間はAIの判断。要件 K-29、AC-K64
 */
export const maxLoginFailures = 5;
export const loginLockMinutes = 15;

const minute = 60 * 1000;

/**
 * その番号のログインを止めている終わりの日時（ISO）。止めていない時は undefined
 * resetAt はパスワードを最後に変えた日時。その前の失敗は数えない
 */
export function loginLockedUntil(
  logs: readonly AuditLog[],
  loginId: string,
  now: Date,
  resetAt?: string,
): string | undefined {
  const windowStart = now.getTime() - loginLockMinutes * minute;
  const events = logs
    .filter(
      (log) =>
        log.targetId === loginId &&
        (log.action === "login" || log.action === "loginFailed") &&
        (resetAt === undefined || log.occurredAt > resetAt),
    )
    .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
  const lastSuccess = events.findLastIndex((log) => log.action === "login");
  const failures = events
    .slice(lastSuccess + 1)
    .filter((log) => new Date(log.occurredAt).getTime() > windowStart);
  if (failures.length < maxLoginFailures) return undefined;
  const last = failures[failures.length - 1]!;
  const until = new Date(
    new Date(last.occurredAt).getTime() + loginLockMinutes * minute,
  );
  return until > now ? until.toISOString() : undefined;
}
