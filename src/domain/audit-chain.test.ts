import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { auditHashOf, chainAuditLog, verifyAuditChain } from "./audit-chain";
import type { AuditLog } from "./audit-log";
import { sha256Hex } from "./sha256";

const logOf = (id: string, extra: Partial<AuditLog> = {}): AuditLog => ({
  id,
  actorId: "E004",
  actorRoles: ["employee"],
  action: "punch",
  targetId: "P1",
  occurredAt: `2026-12-24T0${id.length}:00:00Z`,
  detail: `出勤 ${id}`,
  ...extra,
});

/** 保存の順に、印をつないで並べる */
function chained(ids: readonly string[], start: readonly AuditLog[] = []) {
  return ids.reduce<AuditLog[]>(
    (logs, id) => [...logs, chainAuditLog(logs.at(-1), logOf(id))],
    [...start],
  );
}

describe("SHA-256（I-06）", () => {
  it("Node の crypto と同じ値になる", () => {
    for (const text of [
      "",
      "abc",
      "打刻と申請",
      "a".repeat(55),
      "a".repeat(64),
    ]) {
      expect(sha256Hex(text)).toBe(
        createHash("sha256").update(text, "utf8").digest("hex"),
      );
    }
  });
});

describe("監査ログの印（I-06）", () => {
  it("AC-I06 つないだ記録は、書き換えも削除も無いと確かめられる", () => {
    const logs = chained(["a", "b", "c"]);
    expect(logs[0]?.previousHash).toBe("");
    expect(logs[1]?.previousHash).toBe(logs[0]?.hash);
    expect(logs[2]?.hash).toBe(auditHashOf(logs[2]!));
    expect(verifyAuditChain(logs)).toEqual({
      totalCount: 3,
      legacyCount: 0,
      problems: [],
      lastHash: logs[2]?.hash,
    });
  });

  it("AC-I06 中身を書き換えた記録を見つける", () => {
    const logs = chained(["a", "b", "c"]);
    const edited = logs.map((log) =>
      log.id === "b" ? { ...log, detail: "退勤 b" } : log,
    );
    expect(verifyAuditChain(edited).problems).toEqual([
      { position: 2, log: edited[1], kind: "edited" },
    ]);
  });

  it("AC-I06 印を作り直して書き換えても、次の記録とのつながりが切れて見つかる", () => {
    const logs = chained(["a", "b", "c"]);
    const rehashed = chainAuditLog(logs[0], { ...logs[1]!, detail: "退勤 b" });
    const edited = [logs[0]!, rehashed, logs[2]!];
    expect(verifyAuditChain(edited).problems).toEqual([
      { position: 3, log: logs[2], kind: "missingPrevious" },
    ]);
  });

  it("AC-I06 途中の記録を消すと見つかる。並べ替えも見つかる", () => {
    const logs = chained(["a", "b", "c", "d"]);
    expect(
      verifyAuditChain([logs[0]!, logs[2]!, logs[3]!]).problems.map(
        ({ position, kind }) => [position, kind],
      ),
    ).toEqual([[2, "missingPrevious"]]);
    expect(
      verifyAuditChain([logs[0]!, logs[2]!, logs[1]!, logs[3]!]).problems.map(
        ({ position, kind }) => [position, kind],
      ),
    ).toEqual([[2, "missingPrevious"]]);
  });

  it("AC-I06 印を入れる前の記録は数えるだけにし、印を入れた後に印の無い記録があれば見つける", () => {
    const legacy = [logOf("x"), logOf("y")];
    const logs = chained(["a", "b"], legacy);
    expect(verifyAuditChain(logs)).toMatchObject({
      totalCount: 4,
      legacyCount: 2,
      problems: [],
    });
    const stripped = [...logs, logOf("z")];
    expect(verifyAuditChain(stripped).problems).toEqual([
      { position: 5, log: stripped[4], kind: "missingHash" },
    ]);
  });

  it("AC-I06 データの読み込みで足した記録では、元のつながりが始まってよい。それ以外の所の始まりは見つける", () => {
    const here = chained(["a", "b"]);
    const other = chained(["p", "q"]);
    const importLog = chainAuditLog(other[1], {
      ...logOf("imp"),
      action: "data.import",
      importedAuditLogs: 2,
    });
    expect(verifyAuditChain([...here, ...other, importLog]).problems).toEqual(
      [],
    );
    const restarted = chained(["r"]);
    const logs = [...here, ...restarted];
    expect(verifyAuditChain(logs).problems).toEqual([
      { position: 3, log: restarted[0], kind: "unexplainedStart" },
    ]);
  });
});
