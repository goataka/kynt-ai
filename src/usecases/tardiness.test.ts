import { loadTestData, testStartedOn } from "../demo/test-data";
import type { Dependencies } from "./dependencies";
import { payrollRowsOf, toPayrollCsv } from "./payroll";
import { monthlyTardinessOf } from "./tardiness";
import { attentionByDateOf } from "./timesheet";
import { todayStatusOf } from "./status-summary";
import { unrecordedLabel } from "../domain/attendance-flags";
import { createTestDependencies } from "./test-dependencies";

async function setup(now = "2026-12-25T03:00:00Z") {
  const { dependencies, store } = createTestDependencies(now);
  await loadTestData(store, new Date(now));
  return dependencies;
}
const find = (dependencies: Dependencies, id: string) =>
  dependencies.repositories.employees.list().find((e) => e.id === id)!;

describe("遅刻、早退、欠勤の月の集計（A-10）", () => {
  it("AC-A07 給与向けのCSVの後ろ5列は、勤務表の月の回数と時間と同じ", async () => {
    const dependencies = await setup();
    const csv = toPayrollCsv(
      payrollRowsOf(dependencies, find(dependencies, "E002"), "2026-12"),
    );
    for (const id of ["E004", "E009", "E011"]) {
      const line = csv.split("\r\n").find((l) => l.startsWith(`${id},`))!;
      const { totals } = monthlyTardinessOf(
        dependencies,
        find(dependencies, id),
        "2026-12",
      );
      expect(line.split(",").slice(-8, -3)).toEqual(
        [
          totals.lateCount,
          totals.lateMinutes,
          totals.earlyCount,
          totals.earlyMinutes,
          totals.absentDays,
        ].map(String),
      );
    }
  });

  it("AC-A07 L-61 フレックスの人（E005）は、勤務表で欠勤を数えても、給与向けのCSVの控除の元の5列は0にする", async () => {
    const dependencies = await setup();
    const employee = find(dependencies, "E005");
    expect(
      monthlyTardinessOf(dependencies, employee, "2026-12").totals.noRecordDays,
    ).toBeGreaterThan(0);
    const csv = toPayrollCsv(
      payrollRowsOf(dependencies, find(dependencies, "E002"), "2026-12"),
    );
    const line = csv.split("\r\n").find((l) => l.startsWith("E005,"))!;
    expect(line.split(",").slice(-7, -2)).toEqual(["0", "0", "0", "0", "0"]);
  });

  it("AC-A03 使い始めた日より前の日は、打刻が無くても欠勤にしない", async () => {
    const dependencies = await setup();
    const { days } = monthlyTardinessOf(
      dependencies,
      find(dependencies, "E010"),
      "2026-11",
    );
    const before = [...days.entries()].filter(([date]) => date < testStartedOn);
    expect(before.length).toBeGreaterThan(0);
    expect(before.some(([, day]) => day.noRecord)).toBe(false);
  });

  it("AC-A03 今日より先の日は欠勤にしない", async () => {
    const dependencies = await setup();
    const { days } = monthlyTardinessOf(
      dependencies,
      find(dependencies, "E010"),
      "2026-12",
    );
    const after = [...days.entries()].filter(([date]) => date > "2026-12-25");
    expect(after.some(([, day]) => day.noRecord)).toBe(false);
  });

  it("AC-A04 承認された打刻修正の後の時刻で判定する", async () => {
    const dependencies = await setup();
    const { punches, requests } = dependencies.repositories;
    const late = {
      id: "late-in",
      employeeId: "E010",
      kind: "clockIn",
      location: "office",
      punchedAt: "2026-12-15T00:20:00.000Z",
    } as const;
    punches.append(late);
    punches.append({
      ...late,
      id: "late-out",
      kind: "clockOut",
      punchedAt: "2026-12-15T09:00:00.000Z",
    });
    const lateOf = () =>
      monthlyTardinessOf(
        dependencies,
        find(dependencies, "E010"),
        "2026-12",
      ).days.get("2026-12-15")?.lateMinutes;
    expect(lateOf()).toBe(20);

    requests.save({
      id: "fix-late",
      applicantId: "E010",
      kind: "punchCorrection",
      targetDate: "2026-12-15",
      reason: "出勤の打刻が遅れた",
      correctedPunch: {
        kind: "clockIn",
        location: "office",
        punchedAt: "2026-12-15T00:00:00.000Z",
        replacesPunchId: "late-in",
      },
      status: "approved",
      requestedAt: "2026-12-15T10:00:00.000Z",
      deciderId: "E001",
      decidedAt: "2026-12-15T11:00:00.000Z",
      decisionComment: "",
    });
    expect(lateOf()).toBe(0);
  });
});

describe("変形労働時間制の人の遅刻と早退（D-103）", () => {
  it.each(["E036", "E025"])(
    "AC-A19 L-61 %s が割り当ての始業に遅れて来て早く帰ると、勤務表の月の合計と給与向けのCSVに出る",
    async (id) => {
      // 2026-12-25 は、E036 が9:00から15:00、E025 が9:00から16:00の割り当て
      const dependencies = await setup("2026-12-25T08:00:00Z");
      const row = () =>
        payrollRowsOf(dependencies, find(dependencies, "E002"), "2026-12").find(
          ({ employeeId }) => employeeId === id,
        )!;
      expect(row()).toMatchObject({ lateCount: 0, earlyCount: 0 });
      for (const [kind, time] of [
        ["clockIn", "09:20"],
        ["clockOut", "14:30"],
      ] as const)
        dependencies.repositories.punches.append({
          id: `AC-A19-${kind}`,
          employeeId: id,
          kind,
          location: "office",
          punchedAt: new Date(`2026-12-25T${time}:00+09:00`).toISOString(),
        });
      expect(row()).toMatchObject({
        lateCount: 1,
        lateMinutes: 20,
        earlyCount: 1,
        earlyMinutes: id === "E036" ? 30 : 90,
      });
    },
  );
});

describe("休業の期間の欠勤（A-10）", () => {
  it("AC-A03 AC-E24 育児休業や休職の期間の出勤日は、打刻が無くても欠勤に数えない", async () => {
    const dependencies = await setup();
    expect(
      monthlyTardinessOf(dependencies, find(dependencies, "E010"), "2026-12")
        .totals.noRecordDays,
    ).toBeGreaterThan(0);
    const employee = {
      ...find(dependencies, "E010"),
      absencePeriods: [{ kind: "childcare", from: "2026-11-01" }] as const,
    };
    const { totals } = monthlyTardinessOf(dependencies, employee, "2026-12");
    expect(totals.noRecordDays).toBe(0);
  });
});

describe("出勤日の見方を、勤務表の記録なしと揃える（D-041、RT-10）", () => {
  it("AC-A07 AC-C27 週の所定労働日数が会社の勤務日より少ない人は、どの曜日に働くかを持たないので、打刻の無い平日を欠勤に数えない", async () => {
    const dependencies = await setup();
    const { employees, workStyles } = dependencies.repositories;
    const w01 = workStyles.list().find(({ id }) => id === "W01")!;
    workStyles.save({ ...w01, id: "W99", name: "週3日", weeklyWorkDays: 3 });
    // 12月1日に入社し、まだ1度も打刻していない架空の人
    const newcomer = {
      ...find(dependencies, "E004"),
      id: "E099",
      name: "試し 週三",
      hireDate: "2026-12-01",
      workStyleId: "W01",
    };
    employees.save(newcomer);
    expect(
      monthlyTardinessOf(dependencies, newcomer, "2026-12").totals.noRecordDays,
    ).toBeGreaterThan(0);

    const partTimer = { ...newcomer, workStyleId: "W99" };
    employees.save(partTimer);
    expect(
      monthlyTardinessOf(dependencies, partTimer, "2026-12").totals
        .noRecordDays,
    ).toBe(0);
    // 勤務表の記録なしと、今日の出勤の状況も同じ見方にする（水平展開）
    expect(
      [
        ...attentionByDateOf(dependencies, partTimer, "2026-12").values(),
      ].flat(),
    ).not.toContain(unrecordedLabel);
    const today = todayStatusOf(dependencies, find(dependencies, "E002"));
    expect(
      today.find((g) => g.people.some((p) => p.employeeId === "E099"))!.label,
    ).toBe("休日");
  });
});

describe("シフトの人の出勤日（D-041 の水平展開）", () => {
  it("AC-A05 シフトの人は、会社の休日でも割り当てのある日を出勤日として、打刻が無ければ欠勤に数える", async () => {
    const dependencies = await setup();
    const e009 = find(dependencies, "E009");
    const absentOn = (date: string) =>
      monthlyTardinessOf(dependencies, e009, "2026-12").days.get(date)!
        .noRecord;
    // 2026-12-12 は土曜（会社の休日）。割り当ても打刻も無い
    expect(absentOn("2026-12-12")).toBe(false);

    const sameAsSaturday = dependencies.repositories.shiftAssignments
      .listByEmployee("E009")
      .find(({ date }) => date === "2026-12-19")!;
    dependencies.repositories.shiftAssignments.save({
      ...sameAsSaturday,
      id: "E009:2026-12-12",
      date: "2026-12-12",
    });
    expect(absentOn("2026-12-12")).toBe(true);
  });

  it("L-16 AC-D40 AC-A05 AC-A07 振替で休みにした日は、割り当てが残っていても欠勤に数えない。出勤日にした日は、割り当てが無くても数える（D-108）", async () => {
    const dependencies = await setup();
    const e009 = find(dependencies, "E009");
    const { repositories } = dependencies;
    const noRecordOn = (date: string) =>
      monthlyTardinessOf(dependencies, e009, "2026-12").days.get(date)!
        .noRecord;
    // 打刻の無い 12/12 に割り当てる。12/6 は割り当ても打刻も無い
    repositories.shiftAssignments.save({
      ...repositories.shiftAssignments.listByEmployee("E009")[0]!,
      id: "E009:2026-12-12",
      date: "2026-12-12",
    });
    expect(noRecordOn("2026-12-12")).toBe(true);
    expect(noRecordOn("2026-12-06")).toBe(false);

    repositories.requests.save({
      id: "swap",
      applicantId: "E009",
      kind: "holidaySwap",
      targetDate: "2026-12-06",
      swapDate: "2026-12-12",
      reason: "",
      correctedPunch: undefined,
      status: "approved",
      requestedAt: "2026-12-01T00:00:00Z",
      deciderId: "E008",
      decidedAt: "2026-12-01T01:00:00Z",
      decisionComment: "",
    });
    expect(noRecordOn("2026-12-12")).toBe(false);
    expect(noRecordOn("2026-12-06")).toBe(true);
    // 勤務表の印も同じ見方
    const attention = attentionByDateOf(dependencies, e009, "2026-12");
    expect(attention.get("2026-12-12") ?? []).toEqual([]);
    expect(attention.get("2026-12-06")).toContain("記録なし");
  });

  it("L-16 AC-D40 AC-A07 振替で休みにした日に働いても、残った割り当てと比べた遅刻と早退を、勤務表にも給与向けのCSVにも付けない（D-108）", async () => {
    const dependencies = await setup();
    const e009 = find(dependencies, "E009");
    const { repositories } = dependencies;
    for (const [kind, time] of [
      ["clockIn", "14:30"],
      ["clockOut", "15:00"],
    ] as const) {
      repositories.punches.append({
        id: `swapped-${kind}`,
        employeeId: "E009",
        kind,
        location: "office",
        punchedAt: new Date(`2026-12-21T${time}:00+09:00`).toISOString(),
      });
    }
    const dayOf = () =>
      monthlyTardinessOf(dependencies, e009, "2026-12").days.get("2026-12-21")!;
    const columns = () =>
      toPayrollCsv(
        payrollRowsOf(dependencies, find(dependencies, "E002"), "2026-12"),
      )
        .split("\r\n")
        .find((l) => l.startsWith("E009,"))!
        .split(",")
        .slice(-8, -3)
        .map(Number);
    const before = columns();
    const { lateMinutes, earlyMinutes } = dayOf();
    expect(lateMinutes).toBeGreaterThan(0);
    expect(earlyMinutes).toBeGreaterThan(0);

    repositories.requests.save({
      id: "swap",
      applicantId: "E009",
      kind: "holidaySwap",
      targetDate: "2026-12-06",
      swapDate: "2026-12-21",
      reason: "",
      correctedPunch: undefined,
      status: "approved",
      requestedAt: "2026-12-01T00:00:00Z",
      deciderId: "E008",
      decidedAt: "2026-12-01T01:00:00Z",
      decisionComment: "",
    });
    expect(dayOf()).toMatchObject({ lateMinutes: 0, earlyMinutes: 0 });
    expect(columns()).toEqual([
      before[0]! - 1,
      before[1]! - lateMinutes,
      before[2]! - 1,
      before[3]! - earlyMinutes,
      before[4]!,
    ]);
  });
});
