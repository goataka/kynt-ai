import { loadTestData } from "../demo/test-data";
import type { Dependencies } from "./dependencies";
import {
  acceptHealthInterview,
  HealthInterviewRuleError,
  healthInterviewRequestsFor,
  requestableMonthsOf,
  requestHealthInterview,
} from "./health-interview";
import { noticesFor } from "./notices";
import { createTestDependencies } from "./test-dependencies";

/** 試しのデータを読み込んだ状態。日本時間の2026-12-03 12:00。E003 の11月は、週40時間を超えた時間が80時間を超える */
async function setup(now = "2026-12-03T03:00:00Z") {
  const { dependencies, store, setNow } = createTestDependencies(now);
  await loadTestData(store, new Date(now));
  return { dependencies, setNow };
}

const find = (dependencies: Dependencies, id: string) =>
  dependencies.repositories.employees.list().find((e) => e.id === id)!;

const healthMessages = (dependencies: Dependencies, viewerId: string) =>
  noticesFor(dependencies, find(dependencies, viewerId))
    .filter((n) => n.employeeId === "E003")
    .map((n) => n.message)
    .filter((m) => m.includes("面接指導"));

describe("L-42 医師の面接指導の申出", () => {
  it("L-42 AC-F30 月80時間を超えた月だけを申し出られ、申し出ると監査ログに残る", async () => {
    const { dependencies } = await setup();
    const e003 = find(dependencies, "E003");
    const e004 = find(dependencies, "E004");

    expect(requestableMonthsOf(dependencies, e003)).toEqual(["2026-11"]);
    expect(requestableMonthsOf(dependencies, e004)).toEqual([]);
    expect(() => requestHealthInterview(dependencies, e004, "2026-11")).toThrow(
      HealthInterviewRuleError,
    );

    requestHealthInterview(dependencies, e003, "2026-11");

    expect(healthInterviewRequestsFor(dependencies, e003)).toEqual([
      {
        id: "E003:2026-11",
        employeeId: "E003",
        month: "2026-11",
        requestedOn: "2026-12-03",
      },
    ]);
    expect(requestableMonthsOf(dependencies, e003)).toEqual([]);
    expect(() => requestHealthInterview(dependencies, e003, "2026-11")).toThrow(
      "もう申し出ています",
    );
    const log = dependencies.repositories.auditLogs.list().at(-1)!;
    expect([log.actorId, log.action, log.detail]).toEqual([
      "E003",
      "healthInterview.request",
      "2026-11分",
    ]);
  });

  it("L-42 AC-F30 申し出る前は、月80時間の知らせに申し出られることを出し、申し出た後は出さない", async () => {
    const { dependencies } = await setup();

    expect(healthMessages(dependencies, "E003")).toEqual([
      expect.stringContaining(
        "本人が申請のタブで医師の面接指導を申し出られます",
      ),
    ]);

    requestHealthInterview(dependencies, find(dependencies, "E003"), "2026-11");

    expect(
      healthMessages(dependencies, "E003").some((m) =>
        m.includes("申し出られます"),
      ),
    ).toBe(false);
  });

  it("L-42 AC-F31 人事が受け付けるまで、本人と人事に受付待ちを知らせ、受け付けると日を残す", async () => {
    const { dependencies, setNow } = await setup();
    requestHealthInterview(dependencies, find(dependencies, "E003"), "2026-11");
    const waiting = (viewerId: string) =>
      healthMessages(dependencies, viewerId).filter((m) =>
        m.includes("まだ受け付けていません"),
      );

    expect(waiting("E003")).toHaveLength(1);
    expect(waiting("E002")).toHaveLength(1);
    expect(() =>
      acceptHealthInterview(
        dependencies,
        find(dependencies, "E003"),
        "E003:2026-11",
      ),
    ).toThrow("受け付けられるのは、人事・労務です");

    setNow("2026-12-04T03:00:00Z");
    acceptHealthInterview(
      dependencies,
      find(dependencies, "E002"),
      "E003:2026-11",
    );

    expect(waiting("E003")).toEqual([]);
    expect(
      healthInterviewRequestsFor(dependencies, find(dependencies, "E002")),
    ).toEqual([
      expect.objectContaining({
        acceptedOn: "2026-12-04",
        acceptedById: "E002",
      }),
    ]);
    expect(() =>
      acceptHealthInterview(
        dependencies,
        find(dependencies, "E002"),
        "E003:2026-11",
      ),
    ).toThrow("2026-12-04に受け付けています");
    expect(dependencies.repositories.auditLogs.list().at(-1)?.action).toBe(
      "healthInterview.accept",
    );
  });

  it("L-42 AC-F32 申出は上長と経営者に出さない", async () => {
    const { dependencies } = await setup();
    requestHealthInterview(dependencies, find(dependencies, "E003"), "2026-11");

    // E001 は経営者とシステム管理者。E003 の申出も受付待ちの知らせも見えない
    expect(
      healthInterviewRequestsFor(dependencies, find(dependencies, "E001")),
    ).toEqual([]);
    expect(healthMessages(dependencies, "E001")).toEqual([]);
  });
});
