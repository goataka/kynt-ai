import { describe, expect, it } from "vitest";
import { loadTestData } from "./test-data";
import { createTestDependencies } from "../usecases/test-dependencies";
import { monthlyTimesheetOf } from "../usecases/timesheet";
import { trialWorkStyles } from "../ui/TryAsPanel";

async function setup() {
  const now = "2026-12-25T03:00:00Z";
  const { dependencies, store } = createTestDependencies(now);
  await loadTestData(store, new Date(now));
  const sheetOf = (id: string) => {
    const employee = dependencies.repositories.employees
      .list()
      .find((e) => e.id === id)!;
    return monthlyTimesheetOf(dependencies, employee, "2026-12");
  };
  return { dependencies, sheetOf };
}

const dayOf = (
  sheet: ReturnType<Awaited<ReturnType<typeof setup>>["sheetOf"]>,
  date: string,
) => sheet.result.days.find((d) => d.date === date)!;

describe("AC-K54 T-11 働き方ごとの試し", () => {
  it("AC-K54 T-11 働き方ごとに、その勤務形態の人がいて、12月の平日のほとんどに勤怠が入る", async () => {
    const { sheetOf } = await setup();
    const kinds = new Set<string>();
    for (const { id } of trialWorkStyles) {
      const { style, result } = sheetOf(id);
      kinds.add(style.kind);
      // 週3日の人は、月、水、金の10日ほど
      expect(
        result.days.filter((d) => d.actualMinutes > 0).length,
      ).toBeGreaterThanOrEqual(style.weeklyWorkDays === 3 ? 9 : 11);
    }
    expect([...kinds].sort()).toEqual(
      [
        "discretionary",
        "fixed",
        "flex",
        "manager",
        "shift",
        "variableMonthly",
        "variableYearly",
      ].sort(),
    );
  });

  it("AC-K54 T-11 短時間勤務は、所定を超えた時間と、8時間を超えた法定外が分かれる", async () => {
    const { sheetOf } = await setup();
    const sheet = sheetOf("E026");
    expect(dayOf(sheet, "2026-12-09")).toMatchObject({
      scheduledExcessMinutes: 60,
      legalOvertimeMinutes: 0,
    });
    expect(dayOf(sheet, "2026-12-16")).toMatchObject({
      scheduledExcessMinutes: 120,
      legalOvertimeMinutes: 60,
    });
  });

  it("AC-K54 T-11 フレックスは、日ごとに始業と終業が違い、日では法定外を付けない", async () => {
    const { sheetOf } = await setup();
    const { result } = sheetOf("E024");
    const worked = result.days.filter((d) => d.actualMinutes > 0);
    expect(new Set(worked.map((d) => d.actualMinutes)).size).toBeGreaterThan(3);
    expect(worked.some((d) => d.actualMinutes > 8 * 60)).toBe(true);
    expect(worked.some((d) => d.actualMinutes < 8 * 60)).toBe(true);
    expect(worked.every((d) => d.legalOvertimeMinutes === 0)).toBe(true);
  });

  it("AC-K54 T-11 1か月単位の変形は、割り当てた所定を超えた日に法定外が付き、期間の前に割り当てがある", async () => {
    const { sheetOf, dependencies } = await setup();
    const sheet = sheetOf("E036");
    expect(sheet.style.kind).toBe("variableMonthly");
    // 長い日（所定10時間）を1時間30分延ばした
    expect(dayOf(sheet, "2026-12-10").legalOvertimeMinutes).toBe(90);
    // 短い日（所定5時間）に9時間働いた。8時間を超えた1時間が法定外
    expect(dayOf(sheet, "2026-12-08").legalOvertimeMinutes).toBe(60);
    const assigned =
      dependencies.repositories.shiftAssignments.listByEmployee("E036");
    expect(assigned.length).toBeGreaterThan(20);
  });

  it("AC-K54 T-11 1年単位の変形は、割り当てた所定を超えた日に法定外が付き、対象期間の前に割り当てがある", async () => {
    const { sheetOf, dependencies } = await setup();
    const sheet = sheetOf("E025");
    expect(sheet.style.kind).toBe("variableYearly");
    // 長い日（所定9時間）を1時間30分延ばした
    expect(dayOf(sheet, "2026-12-17").legalOvertimeMinutes).toBe(90);
    expect(dayOf(sheet, "2026-12-16").legalOvertimeMinutes).toBe(0);
    expect(
      dependencies.repositories.shiftAssignments.listByEmployee("E025").length,
    ).toBeGreaterThan(20);
  });

  it("AC-K54 T-11 フレックス（3か月清算）は、清算期間の総枠を出す", async () => {
    const { sheetOf } = await setup();
    const sheet = sheetOf("E038");
    expect(sheet.style.flexSettlementMonths).toBe(3);
    expect(sheet.flexSettlement).toBeDefined();
  });

  it("AC-K54 T-11 週3日の短時間は、月、水、金だけ働き、ほかの曜日は休み", async () => {
    const { sheetOf } = await setup();
    const sheet = sheetOf("E032");
    expect(sheet.style.weeklyWorkDays).toBe(3);
    const worked = sheet.result.days.filter((d) => d.actualMinutes > 0);
    expect(worked.length).toBeGreaterThanOrEqual(9);
    expect(
      sheet.result.days.filter((d) => d.dayType === "workday").length,
    ).toBeLessThan(15);
  });

  it("AC-K54 T-11 裁量労働は、働いた日をみなし9時間で数える", async () => {
    const { sheetOf } = await setup();
    const worked = sheetOf("E040").result.days.filter(
      (d) => d.actualMinutes > 0 && d.dayType === "workday",
    );
    expect(new Set(worked.map((d) => d.actualMinutes)).size).toBeGreaterThan(1);
    expect(worked.every((d) => d.workingMinutes === 9 * 60)).toBe(true);
  });

  it("AC-K54 T-11 管理監督者は、時間外は付かず、深夜の時間だけを数える", async () => {
    const { sheetOf } = await setup();
    const { result } = sheetOf("E021");
    expect(result.legalOvertimeMinutes).toBe(0);
    expect(result.nightMinutes).toBeGreaterThan(0);
  });

  it("AC-K54 T-11 テレワークの人は、在宅と会社の両方の打刻がある", async () => {
    const { dependencies } = await setup();
    const locations = new Set(
      dependencies.repositories.punches
        .listByEmployee("E031")
        .map((p) => p.location),
    );
    expect([...locations].sort()).toEqual(["office", "remote"]);
  });
});
