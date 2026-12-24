import {
  OFF,
  ON,
  UNREAD,
  daysLeft,
  evaluate,
  noteOf,
  sec08Result,
} from "./check-github-security.mjs";

const now = Date.parse("2026-12-24T12:00:00Z");
const sa = (secret, push) => ({
  status: 200,
  json: {
    security_and_analysis: {
      secret_scanning: { status: secret },
      secret_scanning_push_protection: { status: push },
    },
  },
});
const all = {
  repo: sa("enabled", "enabled"),
  vulnerabilityAlerts: { status: 204 },
  defaultSetup: { status: 200, json: { state: "configured" } },
  analyses: { status: 200, json: [] },
  privateReporting: { status: 200, json: { enabled: true } },
};

describe("evaluate と sec08Result", () => {
  it("SEC-08 設定を読むトークンで5項目すべて有効なら満たす", () => {
    const states = evaluate(all, now);
    expect(Object.values(states).map(([s]) => s)).toEqual([ON, ON, ON, ON, ON]);
    expect(sec08Result(states)).toBe("満たす");
  });

  it("SEC-08 1つでも無効なら満たさない", () => {
    const states = evaluate(
      {
        ...all,
        repo: sa("enabled", "disabled"),
        vulnerabilityAlerts: { status: 404 },
      },
      now,
    );
    expect(states.pushProtection[0]).toBe(OFF);
    expect(states.dependabotAlerts[0]).toBe(OFF);
    expect(sec08Result(states)).toBe("満たさない");
  });

  it("SEC-08 設定を読むトークンが無い時は、読めない項目を有効と推測せず、確かめられないにする", () => {
    const states = evaluate(
      {
        repo: undefined,
        vulnerabilityAlerts: undefined,
        defaultSetup: undefined,
        analyses: {
          status: 200,
          json: [{ created_at: "2026-12-20T00:00:00Z" }],
        },
        privateReporting: { status: 200, json: { enabled: true } },
      },
      now,
    );
    expect(states.secretScanning[0]).toBe(UNREAD);
    expect(states.pushProtection[0]).toBe(UNREAD);
    expect(states.dependabotAlerts[0]).toBe(UNREAD);
    expect(states.codeScanning).toEqual([ON, "直近の検査の結果が 4 日前"]);
    expect(states.privateReporting[0]).toBe(ON);
    expect(sec08Result(states)).toBe("確かめられない");
  });

  it("SEC-08 権限の無いトークンの 404 は、無効と見なさない", () => {
    const states = evaluate(
      {
        ...all,
        repo: { status: 200, json: {} },
        vulnerabilityAlerts: { status: 404 },
      },
      now,
    );
    expect(states.dependabotAlerts[0]).toBe(UNREAD);
  });

  it("SEC-08 コードの検査は、古い結果だけで設定も読めない時は確かめられない", () => {
    const states = evaluate(
      {
        ...all,
        defaultSetup: { status: 403 },
        analyses: {
          status: 200,
          json: [{ created_at: "2026-10-01T00:00:00Z" }],
        },
      },
      now,
    );
    expect(states.codeScanning[0]).toBe(UNREAD);
    expect(
      evaluate(
        {
          ...all,
          defaultSetup: { status: 200, json: { state: "not-configured" } },
        },
        now,
      ).codeScanning[0],
    ).toBe(OFF);
  });
});

describe("トークンの期限", () => {
  it("SEC-08 期限の残りの日数を出し、近い時は作り直しを書く", () => {
    const left = daysLeft("2027-01-10 00:00:00 UTC", now);
    expect(left).toBe(16);
    const states = evaluate(all, now);
    expect(noteOf(states, { hasSettingsToken: true, left })).toContain(
      "期限が近いので作り直す",
    );
    expect(noteOf(states, { hasSettingsToken: false })).toContain(
      "SECURITY_SETTINGS_TOKEN が無い",
    );
    expect(daysLeft(undefined, now)).toBeUndefined();
  });
});
