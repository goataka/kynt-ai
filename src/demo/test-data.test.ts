import { toBusinessDate } from "../domain/business-date";
import { addDays, dayTypeOf, weekdayOf } from "../domain/calendar";
import { defaultCompanySettings } from "../domain/company-settings";
import { calculateMonth } from "../domain/time-calculation";
import { groupByWorkDate } from "../domain/work-time";
import { defaultWorkStyles, workStyleProblemsOf } from "../domain/work-style";
import { effectivePunches } from "../domain/effective-punches";
import { createCollectionRepositories } from "../data/collection-repositories";
import { createMemoryStore } from "../data/memory/memory-store";
import { createTestDependencies } from "../usecases/test-dependencies";
import {
  attentionByDateOf,
  closeTotalsOf,
  monthlyTimesheetOf,
} from "../usecases/timesheet";
import {
  loadTestData,
  testEmployees,
  testPunches,
  testRequests,
  testDataFor,
  testDataMonthEnd,
  testDataShift,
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
  it("31人で、全員に勤務形態と、いる上長がある", () => {
    expect(testEmployees).toHaveLength(31);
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

  it("AC-K43 実際の会社に近い人数と所属で、場面に使わない人にもふだんの勤怠が入る", () => {
    const staff = testEmployees.filter(({ id }) => id >= "E021");
    expect(testEmployees.length).toBeGreaterThanOrEqual(30);
    expect(new Set(testEmployees.map((e) => e.department)).size).toBe(6);
    const weekdays = Array.from({ length: 24 }, (_, i) =>
      addDays("2026-12-01", i),
    ).filter((date) => ![0, 6].includes(weekdayOf(date)));
    staff
      // 会社と違う曜日に休む人（E028）は、平日にも休みがあるので外す
      .filter(
        (e) =>
          e.workStyleId !== "W06" &&
          !e.roles.includes("manager") &&
          e.holidayWeekdays === undefined,
      )
      .forEach(({ id }) => {
        const worked = monthOf(id).days.filter(
          (d) => weekdays.includes(d.date) && d.actualMinutes > 0,
        );
        // 休暇と打ち忘れの日のほかは、平日に働いている
        expect(worked.length).toBeGreaterThanOrEqual(weekdays.length - 2);
        // 残業は少しで、36協定の予告（月36時間）に届かない
        expect(monthOf(id).legalOvertimeMinutes).toBeLessThan(36 * 60);
      });
    // 承認を待つ申請が、場面の上長のほかの上長にもある
    const approvers = new Set(
      testRequests
        .filter((r) => r.status === "pending")
        .map(
          (r) =>
            testEmployees.find(({ id }) => id === r.applicantId)!.managerId,
        ),
    );
    expect([...approvers].sort()).toEqual(["E003", "E021", "E029"]);
    // 承認済みの休暇の日には打刻が無い
    testRequests
      .filter(
        (r) =>
          r.applicantId >= "E021" &&
          r.kind === "leave" &&
          r.status === "approved",
      )
      .forEach((r) =>
        expect(
          testPunches.some(
            (p) =>
              p.employeeId === r.applicantId &&
              toBusinessDate(new Date(p.punchedAt)) === r.targetDate,
          ),
        ).toBe(false),
      );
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

    expect(repositories.employees.list()).toHaveLength(31);
    expect(repositories.auditLogs.list().map(({ id }) => id)).toEqual(["old"]);
    expect(repositories.credentials.find("E004")?.hash).toBeTruthy();
    expect(JSON.stringify(store.read("credentials"))).not.toContain(
      "kynt-demo",
    );
  });
});

describe("D-008 読み込む時点より先の記録は入れない", () => {
  // 日本時間の2026-12-16 9:00。E004 はこの日の9時に出勤し、20時に退勤する場面がある
  const now = new Date("2026-12-16T00:00:00Z");
  const { punches, requests } = testRecordsUpTo(now);

  it("D-008 今より後の打刻を入れない。今日の打刻が先に埋まって打刻できなくならない", () => {
    expect(punches.every((p) => new Date(p.punchedAt) <= now)).toBe(true);
    expect(
      punches
        .filter((p) => p.id.startsWith("T-E004-2026-12-16"))
        .map((p) => p.kind),
    ).toEqual(["clockIn"]);
    expect(punches.length).toBeLessThan(testPunches.length);
  });

  it("D-008 今より後に出す申請は入れず、今より後に決める申請は承認待ちに戻す", () => {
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

  it("D-008 今より後に締めの段階を進めた記録は入れない", () => {
    const early = testRecordsUpTo(new Date("2026-12-02T00:00:00Z"));
    expect(early.monthlyCloses.map((c) => c.id)).toEqual(["E005-2026-11"]);
    expect(
      testRecordsUpTo(new Date("2026-12-03T01:00:00Z")).monthlyCloses,
    ).toHaveLength(2);
  });

  it("D-008 先の日付の休暇の予定は、出した日が今より前なら残す", () => {
    expect(requests.find((r) => r.id === "T-R004")).toMatchObject({
      status: "approved",
      targetDate: "2026-12-18",
    });
  });

  it("D-008 2026年12月のすべての記録より後に読み込めば、試しのデータをそのまま入れる", () => {
    const all = testRecordsUpTo(new Date(testDataMonthEnd));
    expect(all.punches).toEqual(testPunches);
    expect(all.requests).toEqual(testRequests);
  });
});

describe("D-014 2027年1月より後に読み込んでも、今の月の勤怠が空にならない", () => {
  it("D-014 2026年12月の間は日付をずらさない", () => {
    expect(testDataShift(new Date("2026-12-01T00:00:00+09:00"))).toEqual({
      months: 0,
      days: 0,
    });
    expect(testDataShift(new Date(testDataMonthEnd))).toEqual({
      months: 0,
      days: 0,
    });
  });

  it("D-014 日本時間で月が変われば、作った月の1日が読み込む月の1日から7日の間に来るよう7の倍数の日だけずらす", () => {
    // 日本時間の2027-01-01 0:00。UTC ではまだ12月31日
    expect(testDataShift(new Date("2026-12-31T15:00:00Z"))).toEqual({
      months: 1,
      days: 35,
    });
    for (const now of [
      "2027-02-10",
      "2027-03-31",
      "2027-09-15",
      "2028-01-20",
    ]) {
      const { days } = testDataShift(new Date(`${now}T12:00:00+09:00`));
      const first = addDays("2026-12-01", days);
      expect(days % 7).toBe(0);
      expect(first.slice(0, 7)).toBe(now.slice(0, 7));
      expect(Number(first.slice(8))).toBeLessThanOrEqual(7);
    }
  });

  it("D-014 2027年1月20日に読み込むと、今の月に打刻があり、曜日と名前の対応は変わらない", () => {
    const now = new Date("2027-01-20T03:00:00Z");
    const data = testRecordsUpTo(now);
    const january = data.punches.filter((p) =>
      toBusinessDate(p.punchedAt).startsWith("2027-01"),
    );
    expect(january.length).toBeGreaterThan(0);
    expect(data.punches.every((p) => new Date(p.punchedAt) <= now)).toBe(true);
    expect(data.startedOn).toBe("2027-01-01");
    const original = new Map(testPunches.map((p) => [p.id, p]));
    for (const p of data.punches) {
      const before = original.get(p.id)!;
      expect(p.employeeId).toBe(before.employeeId);
      expect(weekdayOf(toBusinessDate(p.punchedAt))).toBe(
        weekdayOf(toBusinessDate(before.punchedAt)),
      );
    }
  });

  it("D-014 月ごとの集計と締めは月で、入社日などの日付は打刻と同じ日数でずらす", () => {
    const data = testDataFor(new Date("2027-01-20T03:00:00Z"));
    expect(data.monthlyRecords.map((r) => r.month)).toContain("2026-12");
    expect(data.monthlyRecords.every((r) => r.month < data.startedOn)).toBe(
      true,
    );
    expect(data.monthlyCloses.map((c) => c.month)).toEqual([
      "2026-12",
      "2026-12",
    ]);
    expect(data.agreementStartMonth).toBe(5);
    const e007 = data.employees.find((e) => e.id === "E007")!;
    expect(e007.hireDate).toBe(addDays("2026-04-01", 35));
  });
});

describe("最初から入っている勤務形態の始業、終業、休憩（不具合 D-033）", () => {
  it("AC-B37 試しのデータと自社で始めた時の、固定時間、短時間、裁量労働、管理監督者は、所定と合う始業、終業、休憩が入っている", () => {
    const styles = [...testWorkStyles, ...defaultWorkStyles].filter(
      ({ kind }) => ["fixed", "discretionary", "manager"].includes(kind),
    );
    expect(styles.length).toBeGreaterThanOrEqual(8);
    styles.forEach((style) => {
      expect(style.startTime, style.id).toBeDefined();
      expect(style.endTime, style.id).toBeDefined();
      expect(style.breakMinutes, style.id).toBeGreaterThan(0);
      expect(workStyleProblemsOf(style), style.id).toEqual([]);
    });
  });
});

describe("代理承認者の期間の試し（AC-D28）", () => {
  it("読み込んだ月のどの日でも、E021 の代理承認者の期間の中にある", () => {
    for (const now of [
      "2026-12-01T00:00:00Z",
      "2026-12-29T03:00:00Z",
      "2027-01-01T03:00:00Z",
      "2027-01-31T03:00:00Z",
      "2027-02-28T03:00:00Z",
      "2027-07-15T03:00:00Z",
    ]) {
      const today = toBusinessDate(new Date(now));
      const period = testDataFor(new Date(now)).employees.find(
        (e) => e.id === "E021",
      )?.delegatePeriod;
      expect(period, now).toBeDefined();
      expect(period!.from <= today, now).toBe(true);
      expect(today <= period!.until!, now).toBe(true);
    }
  });
});

describe("前の月の確定の承認を試す人（E005）", () => {
  it.each(["2026-12-25", "2027-01-10", "2027-02-10", "2027-07-31"])(
    "AC-G25 %s に読み込んでも、本人が確定した前の月に平日の打刻があり、承認の画面に合計が出る。要確認の日は無い",
    async (today) => {
      const now = `${today}T03:00:00Z`;
      const { dependencies, store } = createTestDependencies(now);
      await loadTestData(store, new Date(now));
      const { employees, monthlyCloses } = dependencies.repositories;
      const person = employees.list().find(({ id }) => id === "E005")!;
      const month = addDays(`${today.slice(0, 7)}-01`, -1).slice(0, 7);
      expect(monthlyCloses.find("E005", month)?.stage).toBe("confirmed");

      const { days } = monthlyTimesheetOf(dependencies, person, month).result;
      const worked = days.filter(({ actualMinutes }) => actualMinutes > 0);
      expect(worked.length).toBeGreaterThanOrEqual(20);
      expect(attentionByDateOf(dependencies, person, month).size).toBe(0);
      const totals = new Map(closeTotalsOf(dependencies, person, month));
      expect(totals.get("実労働")).toBeGreaterThan(20 * 7 * 60);
    },
  );
});
