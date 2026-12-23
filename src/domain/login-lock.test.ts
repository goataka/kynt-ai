import type { AuditLog } from "./audit-log";
import { loginLockedUntil } from "./login-lock";

const log = (action: string, minute: number, targetId = "E009"): AuditLog => ({
  id: `${action}-${minute}`,
  actorId: targetId,
  action,
  targetId,
  occurredAt: new Date(Date.UTC(2026, 11, 14, 0, minute)).toISOString(),
  detail: "",
});
const at = (minute: number) => new Date(Date.UTC(2026, 11, 14, 0, minute));

describe("ログインの一時的な停止（K-29）", () => {
  it("AC-K64: 15分の間に失敗が5回続くと、最後の失敗から15分止める", () => {
    const logs = [0, 1, 2, 3, 4].map((m) => log("loginFailed", m));
    expect(loginLockedUntil(logs, "E009", at(5))).toBe(
      "2026-12-14T00:19:00.000Z",
    );
    expect(loginLockedUntil(logs, "E009", at(19))).toBeUndefined();
    expect(loginLockedUntil(logs, "E008", at(5))).toBeUndefined();
  });

  it("AC-K64: 15分より前の失敗、成功の前の失敗、パスワードを変える前の失敗は数えない", () => {
    const spread = [0, 1, 2, 3, 20].map((m) => log("loginFailed", m));
    expect(loginLockedUntil(spread, "E009", at(21))).toBeUndefined();
    const withSuccess = [
      ...[0, 1, 2].map((m) => log("loginFailed", m)),
      log("login", 3),
      ...[4, 5].map((m) => log("loginFailed", m)),
    ];
    expect(loginLockedUntil(withSuccess, "E009", at(6))).toBeUndefined();
    const five = [0, 1, 2, 3, 4].map((m) => log("loginFailed", m));
    expect(
      loginLockedUntil(five, "E009", at(6), at(4).toISOString()),
    ).toBeUndefined();
  });
});
