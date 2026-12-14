import { loadTestData } from "../demo/test-data";
import {
  AttendanceRateRuleError,
  grantDatesOf,
  recordAttendanceRate,
} from "./attendance-rate";
import type { Dependencies } from "./dependencies";
import { importEmployees, toEmployeeCsv } from "./employees";
import { leaveSummaryOf } from "./leave";
import { createTestDependencies } from "./test-dependencies";

/** 試しのデータ。日本時間の2026-12-14 12:00 */
async function setup(now = "2026-12-14T03:00:00Z") {
  const { dependencies, store } = createTestDependencies(now);
  await loadTestData(store, new Date(now));
  return { dependencies };
}

const find = (dependencies: Dependencies, id: string) =>
  dependencies.repositories.employees.list().find((e) => e.id === id)!;

const grantOf = (dependencies: Dependencies, id: string, date: string) =>
  leaveSummaryOf(dependencies, find(dependencies, id)).grants.find(
    (g) => g.grantDate === date,
  );

describe("L-11 基準日の出勤率", () => {
  it("L-11 AC-E10 人事が8割未満の出勤率を入れると、その基準日には付与せず、監査ログに残る", async () => {
    const { dependencies } = await setup();
    // E010 は、2025-10-01 から2026-09-30の1年に私傷病の休職が3か月あり、出勤率は75%（試しのデータの説明）
    expect(grantOf(dependencies, "E010", "2026-10-01")?.days).toBe(20);

    recordAttendanceRate(dependencies, find(dependencies, "E002"), "E010", {
      grantDate: "2026-10-01",
      workDays: 245,
      attendedDays: 184,
    });

    expect(grantOf(dependencies, "E010", "2026-10-01")).toEqual(
      expect.objectContaining({
        days: 0,
        belowAttendance: {
          grantDate: "2026-10-01",
          workDays: 245,
          attendedDays: 184,
        },
      }),
    );
    const log = dependencies.repositories.auditLogs.list().at(-1)!;
    expect([log.action, log.before, log.after]).toEqual([
      "leave.attendanceRate",
      "なし（8割を満たすものとして付与）",
      "2026-10-01：全労働日245日、出勤184日（75%）",
    ]);
  });

  it("L-11 AC-E10 8割以上に入れ直すと付与に戻る", async () => {
    const { dependencies } = await setup();
    const hr = find(dependencies, "E002");
    recordAttendanceRate(dependencies, hr, "E010", {
      grantDate: "2026-10-01",
      workDays: 245,
      attendedDays: 184,
    });
    recordAttendanceRate(dependencies, hr, "E010", {
      grantDate: "2026-10-01",
      workDays: 245,
      attendedDays: 196,
    });

    expect(grantOf(dependencies, "E010", "2026-10-01")?.days).toBe(20);
    expect(find(dependencies, "E010").attendanceRates).toHaveLength(1);
  });

  it.each([
    ["人事でない人", "E001", "2026-10-01", 245, 184, "人事・労務です"],
    ["基準日でない日", "E002", "2026-10-02", 245, 184, "基準日から選んで"],
    ["今日より後の基準日", "E002", "2027-10-01", 245, 184, "基準日から選んで"],
    ["全労働日が0", "E002", "2026-10-01", 0, 0, "全労働日は1以上"],
    ["出勤が全労働日より多い", "E002", "2026-10-01", 245, 246, "出勤した日は"],
  ])(
    "L-11 AC-E10 %s は入れられない",
    async (_, actorId, grantDate, workDays, attendedDays, message) => {
      const { dependencies } = await setup();

      expect(() =>
        recordAttendanceRate(
          dependencies,
          find(dependencies, actorId),
          "E010",
          { grantDate, workDays, attendedDays },
        ),
      ).toThrow(message);
    },
  );

  it("L-11 AC-E10 基準日の選択肢は、入社から今日までの基準日", async () => {
    const { dependencies } = await setup();

    expect(grantDatesOf(dependencies, find(dependencies, "E007"))).toEqual([
      "2026-10-01",
    ]);
  });

  it("H-02 従業員をCSVで読み込み直しても、入れた出勤率は残る", async () => {
    const { dependencies } = await setup();
    const hr = find(dependencies, "E002");
    recordAttendanceRate(dependencies, hr, "E010", {
      grantDate: "2026-10-01",
      workDays: 245,
      attendedDays: 184,
    });

    importEmployees(
      dependencies,
      hr,
      toEmployeeCsv(dependencies.repositories.employees.list()),
    );

    expect(grantOf(dependencies, "E010", "2026-10-01")?.days).toBe(0);
  });

  it("L-11 AC-E10 付与を無くすと承認済みの年次有給休暇が引けなくなる時は、入れられない", async () => {
    const { dependencies } = await setup();
    // E007 は2026-04-01入社で、最初の付与が2026-10-01。その付与から1日取る承認済みの休暇を置く
    dependencies.repositories.requests.save({
      id: "R-test",
      applicantId: "E007",
      kind: "leave",
      targetDate: "2026-12-15",
      reason: "",
      correctedPunch: undefined,
      leave: { typeId: "annual", unit: "full" },
      status: "approved",
      requestedAt: "2026-12-10T00:00:00Z",
      deciderId: "E003",
      decidedAt: "2026-12-10T01:00:00Z",
      decisionComment: "",
    });

    expect(() =>
      recordAttendanceRate(dependencies, find(dependencies, "E002"), "E007", {
        grantDate: "2026-10-01",
        workDays: 100,
        attendedDays: 10,
      }),
    ).toThrow(AttendanceRateRuleError);
    expect(find(dependencies, "E007").attendanceRates).toBeUndefined();
  });
});
