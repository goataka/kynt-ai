import {
  ClockWentBackError,
  PlaceError,
  PunchNotAllowedError,
  recordPunch,
} from "./punch";
import { createTestDependencies } from "./test-dependencies";

const clockIn = {
  employeeId: "e1",
  kind: "clockIn",
  location: "office",
} as const;

describe("recordPunch", () => {
  it("AC-A12 L-65 休憩の開始を中抜けにすると、打刻と監査ログに中抜けと残る。ほかの打刻には付かない", () => {
    const { dependencies, setNow } = createTestDependencies(
      "2026-12-14T00:00:00Z",
    );
    const start = recordPunch(dependencies, { ...clockIn, away: true });
    setNow("2026-12-14T03:00:00Z");
    const away = recordPunch(dependencies, {
      ...clockIn,
      kind: "breakStart",
      location: "remote",
      away: true,
    });

    expect(start.away).toBeUndefined();
    expect(away.away).toBe(true);
    expect(dependencies.repositories.auditLogs.list()[1]).toMatchObject({
      detail: "休憩の開始（中抜け） テレワーク",
    });
  });

  it("打刻を追記し、監査ログを残す", () => {
    const { dependencies } = createTestDependencies("2026-12-14T00:00:00Z");

    const punch = recordPunch(dependencies, clockIn);

    expect(punch.punchedAt).toBe("2026-12-14T00:00:00.000Z");
    expect(dependencies.repositories.punches.listByEmployee("e1")).toEqual([
      punch,
    ]);
    expect(dependencies.repositories.auditLogs.list()).toMatchObject([
      { actorId: "e1", action: "punch", targetId: punch.id },
    ]);
  });

  it("AC-A08 訪問の開始には訪問先の名前が要り、名前は打刻と監査ログに残る。訪問の間は休憩を押せない", () => {
    const { dependencies, setNow } = createTestDependencies(
      "2026-12-14T00:00:00Z",
    );
    recordPunch(dependencies, clockIn);
    setNow("2026-12-14T00:30:00Z");
    expect(() =>
      recordPunch(dependencies, { ...clockIn, kind: "visitStart", place: " " }),
    ).toThrow(PlaceError);
    const visit = recordPunch(dependencies, {
      ...clockIn,
      kind: "visitStart",
      place: " A地区1 ",
    });
    expect(visit.place).toBe("A地区1");
    expect(dependencies.repositories.auditLogs.list().at(-1)?.detail).toBe(
      "訪問の開始 出社 A地区1",
    );
    expect(() =>
      recordPunch(dependencies, { ...clockIn, kind: "breakStart" }),
    ).toThrow(PunchNotAllowedError);
    expect(() =>
      recordPunch(dependencies, {
        ...clockIn,
        kind: "visitEnd",
        place: "あ".repeat(41),
      }),
    ).toThrow("場所の名前は40文字までにしてください。");
  });

  it("順番に合わない打刻は断り、何も残さない", () => {
    const { dependencies } = createTestDependencies("2026-12-14T00:00:00Z");

    expect(() =>
      recordPunch(dependencies, { ...clockIn, kind: "clockOut" }),
    ).toThrow(PunchNotAllowedError);
    expect(dependencies.repositories.punches.listByEmployee("e1")).toEqual([]);
    expect(dependencies.repositories.auditLogs.list()).toEqual([]);
  });

  it("L-30 AC-K04 前の打刻より早い時刻では打刻できない", () => {
    const { dependencies, setNow } = createTestDependencies(
      "2026-12-14T09:00:00Z",
    );
    recordPunch(dependencies, clockIn);
    setNow("2026-12-14T08:59:00Z");

    expect(() =>
      recordPunch(dependencies, { ...clockIn, kind: "clockOut" }),
    ).toThrow(ClockWentBackError);
  });

  it("AC-K04 A-03 前の打刻より早い時刻の打刻は、理由を出して受け付けず、打刻も監査ログも足さない", () => {
    const { dependencies, setNow } = createTestDependencies(
      "2026-12-14T09:00:00Z",
    );
    recordPunch(dependencies, clockIn);
    const punches = dependencies.repositories.punches.listByEmployee("e1");
    const logs = dependencies.repositories.auditLogs.list();
    setNow("2026-12-14T08:59:00Z");

    expect(() =>
      recordPunch(dependencies, { ...clockIn, kind: "clockOut" }),
    ).toThrow(
      "前の打刻より早い時刻では打刻できません。最後の打刻は 2026-12-14 18:00 です。",
    );
    expect(dependencies.repositories.punches.listByEmployee("e1")).toEqual(
      punches,
    );
    expect(dependencies.repositories.auditLogs.list()).toEqual(logs);
  });
});

describe("先の時刻の打刻修正が残っている時の打刻 要件 A-01、D-02", () => {
  it("L-30 L-31 AC-D16 前の版で承認された、先の日の打刻修正があっても、今日の打刻ができる", () => {
    const { dependencies, setNow } = createTestDependencies(
      "2026-12-14T00:00:00Z",
    );
    dependencies.repositories.requests.save({
      id: "legacy",
      applicantId: "e1",
      kind: "punchCorrection",
      targetDate: "2026-12-20",
      reason: "前の版の申請",
      correctedPunch: {
        kind: "clockIn",
        location: "office",
        punchedAt: "2026-12-20T00:00:00.000Z",
        replacesPunchId: undefined,
      },
      status: "approved",
      requestedAt: "2026-12-13T00:00:00.000Z",
      deciderId: "m1",
      decidedAt: "2026-12-13T01:00:00.000Z",
      decisionComment: "",
    });

    recordPunch(dependencies, clockIn);
    setNow("2026-12-14T09:00:00Z");
    recordPunch(dependencies, { ...clockIn, kind: "clockOut" });

    expect(
      dependencies.repositories.punches
        .listByEmployee("e1")
        .map(({ kind }) => kind),
    ).toEqual(["clockIn", "clockOut"]);
  });
});
