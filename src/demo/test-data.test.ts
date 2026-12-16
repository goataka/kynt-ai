import { dayTypeOf } from "../domain/calendar";
import { defaultCompanySettings } from "../domain/company-settings";
import { calculateMonth } from "../domain/time-calculation";
import { groupByWorkDate } from "../domain/work-time";
import { effectivePunches } from "../domain/effective-punches";
import { createCollectionRepositories } from "../data/collection-repositories";
import { createMemoryStore } from "../data/memory/memory-store";
import {
  loadTestData,
  testEmployees,
  testPunches,
  testRequests,
  testRecordsUpTo,
  testWorkStyles,
} from "./test-data";

/** 試しのデータの場面が、受け入れ基準どおりの結果になるかを確かめる */
function monthOf(employeeId: string) {
  const employee = testEmployees.find(({ id }) => id === employeeId)!;
  const style = testWorkStyles.find(({ id }) => id === employee.workStyleId)!;
  const byDate = groupByWorkDate(
    effectivePunches(
      employeeId,
      testPunches.filter((p) => p.employeeId === employeeId),
      testRequests,
    ),
  );
  return calculateMonth({
    month: "2026-12",
    style,
    dayTypeOf: (date) => dayTypeOf(date, defaultCompanySettings.calendar),
    punchesOf: (date) => byDate.get(date) ?? [],
    now: "2026-12-31T00:00:00+09:00",
  });
}

const dayOf = (employeeId: string, date: string) =>
  monthOf(employeeId).days.find((d) => d.date === date)!;

describe("試しのデータ", () => {
  it("11人で、全員に勤務形態と、いる上長がある", () => {
    expect(testEmployees).toHaveLength(11);
    const ids = new Set(testEmployees.map(({ id }) => id));
    testEmployees.forEach((employee) => {
      expect(testWorkStyles.map(({ id }) => id)).toContain(
        employee.workStyleId,
      );
      if (employee.managerId) expect(ids).toContain(employee.managerId);
    });
  });

  it.each([
    ["AC-C01", "E004", "2026-12-01", { legalOvertimeMinutes: 120 }],
    [
      "AC-C02",
      "E007",
      "2026-12-01",
      { scheduledExcessMinutes: 120, legalOvertimeMinutes: 0 },
    ],
    [
      "AC-C03",
      "E004",
      "2026-12-02",
      { legalOvertimeMinutes: 120, nightMinutes: 120 },
    ],
    [
      "AC-C04",
      "E009",
      "2026-12-02",
      { actualMinutes: 480, nightMinutes: 420, legalOvertimeMinutes: 0 },
    ],
    [
      "AC-C05",
      "E004",
      "2026-12-12",
      { scheduledHolidayMinutes: 240, legalOvertimeMinutes: 240 },
    ],
    ["AC-C06", "E009", "2026-12-13", { legalHolidayMinutes: 240 }],
    ["AC-C08", "E004", "2026-12-14", { insufficientBreak: true }],
    ["AC-C14", "E004", "2026-12-15", { missingClockOut: true }],
    [
      "AC-C11",
      "E003",
      "2026-12-16",
      { legalOvertimeMinutes: 0, nightMinutes: 60 },
    ],
    [
      "AC-C12",
      "E006",
      "2026-12-16",
      { actualMinutes: 660, workingMinutes: 540, legalOvertimeMinutes: 60 },
    ],
    [
      "AC-C16",
      "E009",
      "2026-12-19",
      { legalHolidayMinutes: 360, nightMinutes: 420 },
    ],
    ["AC-C17", "E009", "2026-12-20", { legalHolidayMinutes: 120 }],
  ] as const)("%s の場面", (_, employeeId, date, expected) => {
    expect(dayOf(employeeId, date)).toMatchObject(expected);
  });

  it("AC-F01 E011 の12月の法定外は36時間", () => {
    expect(monthOf("E011").legalOvertimeMinutes).toBe(36 * 60);
  });

  it("AC-I03 読み込むと今のデータを置き換え、全員が同じパスワードで入れるようにする。監査ログは残す", async () => {
    const store = createMemoryStore();
    const repositories = createCollectionRepositories(store);
    repositories.auditLogs.append({
      id: "old",
      actorId: "x",
      action: "punch",
      targetId: "x",
      occurredAt: "2026-12-01T00:00:00.000Z",
      detail: "",
    });

    await loadTestData(store, new Date("2026-12-13T00:00:00Z"));

    expect(repositories.employees.list()).toHaveLength(11);
    expect(repositories.auditLogs.list().map(({ id }) => id)).toEqual(["old"]);
    expect(repositories.credentials.find("E004")?.hash).toBeTruthy();
    expect(JSON.stringify(store.read("credentials"))).not.toContain(
      "kynt-demo",
    );
  });
});

describe("D-007 読み込む時点より先の記録は入れない", () => {
  // 日本時間の2026-12-16 9:00。E004 はこの日の9時に出勤し、20時に退勤する場面がある
  const now = new Date("2026-12-16T00:00:00Z");
  const { punches, requests } = testRecordsUpTo(now);

  it("D-007 今より後の打刻を入れない。今日の打刻が先に埋まって打刻できなくならない", () => {
    expect(punches.every((p) => new Date(p.punchedAt) <= now)).toBe(true);
    expect(
      punches
        .filter((p) => p.id.startsWith("T-E004-2026-12-16"))
        .map((p) => p.kind),
    ).toEqual(["clockIn"]);
    expect(punches.length).toBeLessThan(testPunches.length);
  });

  it("D-007 今より後に出す申請は入れず、今より後に決める申請は承認待ちに戻す", () => {
    expect(requests.find((r) => r.id === "T-R002")).toBeUndefined();
    expect(requests.every((r) => new Date(r.requestedAt) <= now)).toBe(true);
    const before = testRecordsUpTo(new Date("2026-12-15T23:00:00Z"));
    expect(before.requests.find((r) => r.id === "T-R001")).toBeUndefined();
    const beforeDecision = testRecordsUpTo(new Date("2026-12-16T00:30:00Z"));
    expect(
      beforeDecision.requests.find((r) => r.id === "T-R001"),
    ).toMatchObject({
      status: "pending",
      deciderId: undefined,
      decidedAt: undefined,
    });
  });

  it("D-007 今より後に締めの段階を進めた記録は入れない", () => {
    const early = testRecordsUpTo(new Date("2026-12-02T00:00:00Z"));
    expect(early.monthlyCloses.map((c) => c.id)).toEqual(["E005-2026-11"]);
    expect(
      testRecordsUpTo(new Date("2026-12-03T01:00:00Z")).monthlyCloses,
    ).toHaveLength(2);
  });

  it("D-007 先の日付の休暇の予定は、出した日が今より前なら残す", () => {
    expect(requests.find((r) => r.id === "T-R004")).toMatchObject({
      status: "approved",
      targetDate: "2026-12-18",
    });
  });

  it("D-007 すべての記録より後に読み込めば、試しのデータをそのまま入れる", () => {
    const all = testRecordsUpTo(new Date("2027-12-31T00:00:00Z"));
    expect(all.punches).toEqual(testPunches);
    expect(all.requests).toEqual(testRequests);
  });
});
