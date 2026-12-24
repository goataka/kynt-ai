import {
  OFF,
  ON,
  OUT,
  UNREAD,
  evaluate,
  noteOf,
  sec08Result,
} from "./check-github-security.mjs";

const now = Date.parse("2026-12-24T12:00:00Z");
const all = {
  dependabot: { status: 200, json: [] },
  analyses: { status: 200, json: [{ created_at: "2026-12-20T00:00:00Z" }] },
  privateReporting: { status: 200, json: { enabled: true } },
};

describe("evaluate と sec08Result", () => {
  it("SEC-08 追加のトークンなしで読める3項目がすべて有効なら満たす", () => {
    const states = evaluate(all, now);
    expect(states.dependabotAlerts[0]).toBe(ON);
    expect(states.codeScanning[0]).toBe(ON);
    expect(states.privateReporting[0]).toBe(ON);
    expect(sec08Result(states)).toBe("満たす");
  });

  it("SEC-08 1つでも無効なら満たさない", () => {
    const states = evaluate(
      {
        ...all,
        privateReporting: { status: 200, json: { enabled: false } },
      },
      now,
    );
    expect(states.privateReporting[0]).toBe(OFF);
    expect(sec08Result(states)).toBe("満たさない");
  });

  it("SEC-08 Dependabot の知らせが無効と返れば、無効にする", () => {
    const states = evaluate(
      {
        ...all,
        dependabot: {
          status: 403,
          json: {
            message: "Dependabot alerts are disabled for this repository.",
          },
        },
      },
      now,
    );
    expect(states.dependabotAlerts[0]).toBe(OFF);
    expect(sec08Result(states)).toBe("満たさない");
  });

  it("SEC-08 Dependabot の知らせを読む権限が GITHUB_TOKEN に無い応答の時だけ範囲の外にし、ほかが有効なら満たす", () => {
    const states = evaluate(
      {
        ...all,
        dependabot: {
          status: 403,
          json: { message: "Resource not accessible by integration" },
        },
      },
      now,
    );
    expect(states.dependabotAlerts[0]).toBe(OUT);
    expect(sec08Result(states)).toBe("満たす");
  });

  it("SEC-08 Dependabot の知らせがほかの理由で読めない時は、読めないにして確かめられないにする", () => {
    for (const dependabot of [
      { status: 403, json: { message: "Forbidden" } },
      { status: 404, json: { message: "Not Found" } },
      { status: 500 },
      undefined,
    ]) {
      const states = evaluate({ ...all, dependabot }, now);
      expect(states.dependabotAlerts[0]).toBe(UNREAD);
      expect(sec08Result(states)).toBe("確かめられない");
    }
  });

  it("SEC-08 コードの検査の結果が古ければ無効、読めなければ確かめられない", () => {
    const old = evaluate(
      {
        ...all,
        analyses: {
          status: 200,
          json: [{ created_at: "2026-10-01T00:00:00Z" }],
        },
      },
      now,
    );
    expect(old.codeScanning[0]).toBe(OFF);
    const unread = evaluate({ ...all, analyses: { status: 403 } }, now);
    expect(unread.codeScanning[0]).toBe(UNREAD);
    expect(sec08Result(unread)).toBe("確かめられない");
  });
});

describe("noteOf", () => {
  it("SEC-08 範囲の外の設定の名前と、代わりの根拠を書き、有効とは書かない", () => {
    const note = noteOf(
      evaluate(
        {
          ...all,
          dependabot: {
            status: 403,
            json: { message: "Resource not accessible by integration" },
          },
        },
        now,
      ),
    );
    expect(note).toContain(
      "範囲の外（画面でしか分からない）：Dependabot の知らせ（GITHUB_TOKEN では読めない（403 Resource not accessible by integration））、secret scanning、push protection",
    );
    expect(note).toContain("代わりの根拠：秘密情報の混入は SEC-02");
    expect(note).not.toContain("secret scanning：有効");
  });
});
