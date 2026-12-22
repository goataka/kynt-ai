import { describe, expect, it } from "vitest";
import { testEmployees, testWorkStyles } from "../demo/test-data";
import { addDays } from "../domain/calendar";
import type { Employee } from "../domain/employee";
import { shiftAssignmentIdOf } from "../domain/shift";
import { PunchKind, WorkLocation } from "../domain/punch";
import { WorkStyleKind, type WorkStyle } from "../domain/work-style";
import { overtimeReportOf } from "./overtime";
import { saveShiftMonth, shiftMonthOf, ShiftRuleError } from "./shifts";
import { createTestDependencies } from "./test-dependencies";
import { monthlyTimesheetOf } from "./timesheet";
import { saveWorkStyle, WorkStyleRuleError } from "./work-styles";
import { CloseAction, CloseStage } from "../domain/monthly-close";
import { changeCloseStage, closeStageOf } from "./monthly-close";

/*
 * 1年単位の変形労働時間制。要件 B-08
 * テストの中だけ、E009 の勤務形態を W95（2027年1月から4月の4か月を対象期間）にする
 */
const yearly: WorkStyle = {
  id: "W95",
  name: "1年単位の変形（4か月）",
  kind: WorkStyleKind.variableYearly,
  scheduledMinutes: 480,
  deemedMinutes: 0,
  variablePeriodMonths: 4,
  variablePeriodStartMonth: "2027-01",
  patterns: [
    {
      id: "P8",
      name: "8時間",
      startTime: "09:00",
      endTime: "18:00",
      breakMinutes: 60,
    },
    {
      id: "P10",
      name: "10時間",
      startTime: "08:00",
      endTime: "19:00",
      breakMinutes: 60,
    },
  ],
};

const byId = (id: string): Employee => {
  const found = testEmployees.find((e) => e.id === id);
  if (!found) throw new Error(id);
  return found;
};

const jstToUtc = (date: string, time: string) =>
  new Date(`${date}T${time}:00+09:00`).toISOString();

const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

function datesBetween(first: string, last: string) {
  const dates: string[] = [];
  for (let d = first; d <= last; d = addDays(d, 1)) dates.push(d);
  return dates;
}

function setup(now: string, employee: Partial<Employee> = {}) {
  const context = createTestDependencies(now);
  const { repositories } = context.dependencies;
  testWorkStyles.forEach((w) => repositories.workStyles.save(w));
  repositories.workStyles.save(yearly);
  testEmployees.forEach((e) => repositories.employees.save(e));
  const target: Employee = {
    ...byId("E009"),
    workStyleId: "W95",
    ...employee,
  };
  repositories.employees.save(target);
  let count = 0;
  /** 割り当てを直接入れる（期限の確かめを通さない計算のテスト用） */
  const assign = (dates: readonly string[], patternId = "P8") =>
    dates.forEach((date) =>
      repositories.shiftAssignments.save({
        id: shiftAssignmentIdOf(target.id, date),
        employeeId: target.id,
        date,
        patternId,
      }),
    );
  /** 9時から始めて休憩1時間で hours 時間働く */
  const work = (dates: readonly string[], hours = 8) =>
    dates.forEach((date) => {
      const end = String(9 + hours + 1).padStart(2, "0");
      for (const [kind, time] of [
        [PunchKind.clockIn, "09:00"],
        [PunchKind.breakStart, "12:00"],
        [PunchKind.breakEnd, "13:00"],
        [PunchKind.clockOut, `${end}:00`],
      ] as const) {
        count += 1;
        repositories.punches.append({
          id: `P${count}`,
          employeeId: target.id,
          kind,
          location: WorkLocation.office,
          punchedAt: jstToUtc(date, time),
        });
      }
    });
  return { ...context, target, assign, work };
}

const legal = (
  dependencies: Parameters<typeof monthlyTimesheetOf>[0],
  target: Employee,
  month: string,
) =>
  monthlyTimesheetOf(dependencies, target, month).result.legalOvertimeMinutes;

describe("1年単位の変形の勤務表（B-08）", () => {
  it("L-13 AC-B34 対象期間の労働が総枠を超えた分は、最後の月の法定外にする", () => {
    const { dependencies, target, assign, work } = setup(
      "2027-05-10T00:00:00Z",
    );
    const weekdays = datesBetween("2027-01-01", "2027-04-30").filter(
      (d) => weekdayOf(d) !== 0 && weekdayOf(d) !== 6,
    );
    assign(weekdays);
    work(weekdays);
    expect(legal(dependencies, target, "2027-01")).toBe(0);
    expect(legal(dependencies, target, "2027-03")).toBe(0);
    // 平日86日×8時間 = 41280分。総枠は40時間×120日÷7 = 41142分
    expect(legal(dependencies, target, "2027-04")).toBe(138);
    const april = monthlyTimesheetOf(dependencies, target, "2027-04");
    expect(april.variablePeriod?.variablePeriod.isLast).toBe(true);
    expect(april.result.days.at(-1)?.legalOvertimeMinutes).toBe(138);
  });

  it("L-13 AC-B34 月をまたぐ週は、対象期間の中で続けて数える", () => {
    const { dependencies, target, assign, work } = setup(
      "2027-05-10T00:00:00Z",
    );
    // 2027-03-28（日）からの週。月曜から金曜に8時間を割り当て、土曜の4月3日も8時間働く
    const week = [
      "2027-03-29",
      "2027-03-30",
      "2027-03-31",
      "2027-04-01",
      "2027-04-02",
    ];
    assign(week);
    work([...week, "2027-04-03"]);
    const april = monthlyTimesheetOf(dependencies, target, "2027-04");
    const day = (date: string) =>
      april.result.days.find((d) => d.date === date)?.legalOvertimeMinutes;
    expect(day("2027-04-01")).toBe(0);
    expect(day("2027-04-02")).toBe(0);
    // 3月の3日と合わせて週40時間に達した後の8時間
    expect(day("2027-04-03")).toBe(480);
    expect(legal(dependencies, target, "2027-03")).toBe(0);
  });

  it("AC-B35 対象期間の途中で退職した人は、退職した月に在籍した期間で清算する", () => {
    const saturdaysAndWeekdays = datesBetween(
      "2027-01-01",
      "2027-02-28",
    ).filter((d) => weekdayOf(d) !== 0);
    const retired = setup("2027-05-10T00:00:00Z", { retireDate: "2027-02-28" });
    retired.assign(saturdaysAndWeekdays);
    retired.work(saturdaysAndWeekdays);
    // 50日×8時間 = 24000分。在籍した59日の総枠は20228分
    expect(legal(retired.dependencies, retired.target, "2027-01")).toBe(0);
    expect(legal(retired.dependencies, retired.target, "2027-02")).toBe(3772);
    const staying = setup("2027-05-10T00:00:00Z");
    staying.assign(saturdaysAndWeekdays);
    staying.work(saturdaysAndWeekdays);
    expect(legal(staying.dependencies, staying.target, "2027-02")).toBe(0);
  });

  it("AC-B35 対象期間の途中で入社した人は、入社した日からの期間で清算する", () => {
    const { dependencies, target, assign, work } = setup(
      "2027-05-10T00:00:00Z",
      {
        hireDate: "2027-03-01",
      },
    );
    const days = datesBetween("2027-03-01", "2027-04-30").filter(
      (d) => weekdayOf(d) !== 0,
    );
    assign(days);
    work(days);
    // 53日×8時間 = 25440分。在籍した61日の総枠は20914分
    expect(legal(dependencies, target, "2027-03")).toBe(0);
    expect(legal(dependencies, target, "2027-04")).toBe(4526);
  });

  it("L-04 AC-B36 対象期間が3か月を超える人の36協定の上限は、月42時間", () => {
    const { dependencies, target, assign, work } = setup(
      "2027-02-10T00:00:00Z",
    );
    const weekdays = datesBetween("2027-01-01", "2027-01-31").filter(
      (d) => weekdayOf(d) !== 0 && weekdayOf(d) !== 6,
    );
    assign(weekdays);
    work(weekdays, 11);
    const report = overtimeReportOf(dependencies, target, "2027-01");
    expect(report.status?.alerts.map((a) => a.message).join("")).toContain(
      "月42時間の上限を超えました",
    );
  });
});

describe("1年単位の変形の割り当て（B-08）", () => {
  const hr = () => byId("E002");
  const monthDays = (month: string, pick: (date: string) => boolean) =>
    Object.fromEntries(
      datesBetween(`${month}-01`, addDays(`${month}-28`, 3))
        .filter((d) => d.startsWith(month) && pick(d))
        .map((d) => [d, "P8"]),
    );
  const weekdays = (d: string) => weekdayOf(d) !== 0 && weekdayOf(d) !== 6;

  it("L-13 AC-B33 最初の月は対象期間の前まで、2か月目からは月の初日の30日前まで割り当てを変えられる", () => {
    const before = setup("2026-12-14T00:00:00Z");
    expect(
      saveShiftMonth(before.dependencies, hr(), {
        employeeId: before.target.id,
        month: "2027-01",
        patternIds: monthDays("2027-01", weekdays),
      }),
    ).toBeGreaterThan(0);
    const view = shiftMonthOf(before.dependencies, before.target, "2027-02");
    expect(view.variable?.whole).toEqual({
      first: "2027-01-01",
      last: "2027-04-30",
    });
    expect(view.variable?.yearly?.deadline).toBe("2027-01-02");
    expect(view.variable?.otherMinutes).toBe(21 * 480);

    const started = setup("2027-01-05T00:00:00Z");
    expect(() =>
      saveShiftMonth(started.dependencies, hr(), {
        employeeId: started.target.id,
        month: "2027-01",
        patternIds: monthDays("2027-01", weekdays),
      }),
    ).toThrow("対象期間（2027-01-01から2027-04-30）が始まったので");
    expect(() =>
      saveShiftMonth(started.dependencies, hr(), {
        employeeId: started.target.id,
        month: "2027-02",
        patternIds: monthDays("2027-02", weekdays),
      }),
    ).toThrow("月の初日の30日前（2027-01-02）までに決めます");
    expect(
      saveShiftMonth(started.dependencies, hr(), {
        employeeId: started.target.id,
        month: "2027-03",
        patternIds: monthDays("2027-03", weekdays),
      }),
    ).toBeGreaterThan(0);
  });

  it("L-13 AC-B33 1週52時間を超える割り当ては保存しない", () => {
    const { dependencies, target } = setup("2026-12-14T00:00:00Z");
    // 2027-01-10（日）からの週の月曜から土曜に10時間：60時間
    const patternIds = Object.fromEntries(
      datesBetween("2027-01-11", "2027-01-16").map((d) => [d, "P10"]),
    );
    expect(() =>
      saveShiftMonth(dependencies, hr(), {
        employeeId: target.id,
        month: "2027-01",
        patternIds,
      }),
    ).toThrow(ShiftRuleError);
    expect(() =>
      saveShiftMonth(dependencies, hr(), {
        employeeId: target.id,
        month: "2027-01",
        patternIds,
      }),
    ).toThrow("2027-01-10からの週の所定が60時間0分で、1週52時間を超えます");
  });

  it("AC-B33 割り当てを決めた月の勤務パターンの時間は変えられない", () => {
    const { dependencies, assign } = setup("2027-01-05T00:00:00Z");
    assign(["2027-01-04"]);
    expect(() =>
      saveWorkStyle(dependencies, hr(), {
        ...yearly,
        patterns: [
          {
            id: "P8",
            name: "8時間",
            startTime: "09:00",
            endTime: "17:30",
            breakMinutes: 60,
          },
          ...(yearly.patterns ?? []).slice(1),
        ],
      }),
    ).toThrow(WorkStyleRuleError);
  });

  it("AC-B32 人事は1年単位の変形を登録でき、対象期間が無ければ断る", () => {
    const { dependencies } = setup("2026-12-14T00:00:00Z");
    saveWorkStyle(dependencies, hr(), { ...yearly, id: "W96" });
    expect(
      dependencies.repositories.workStyles.list().find((w) => w.id === "W96")
        ?.variablePeriodMonths,
    ).toBe(4);
    expect(() =>
      saveWorkStyle(dependencies, hr(), {
        ...yearly,
        id: "W97",
        variablePeriodMonths: undefined,
      }),
    ).toThrow(WorkStyleRuleError);
  });
});

describe("1年単位の変形の締めの順番", () => {
  it("AC-B35 同じ対象期間の前の月を締めていない時は後の月を締めず、後の月を締めた後は前の月の締めを解除しない", () => {
    const { dependencies, target } = setup("2027-05-10T09:00:00+09:00");
    const { repositories } = dependencies;
    ["2027-01", "2027-02"].forEach((month) =>
      repositories.monthlyCloses.save({
        id: `${target.id}-${month}`,
        employeeId: target.id,
        month,
        stage: CloseStage.approved,
        updatedAt: "2027-05-01T00:00:00.000Z",
        updatedBy: "E003",
      }),
    );
    const hr = byId("E002");
    const change = (action: CloseAction, month: string) =>
      changeCloseStage(dependencies, hr, {
        warningsAccepted: true,
        action,
        employeeId: target.id,
        month,
        reason: "テストのため",
      });

    expect(() => change(CloseAction.close, "2027-02")).toThrow(
      /対象期間）の前の月（2027-01分）を締めていない/,
    );
    change(CloseAction.close, "2027-01");
    change(CloseAction.close, "2027-02");
    expect(() => change(CloseAction.reopen, "2027-01")).toThrow(
      /対象期間）の後の月（2027-02分）を締めている/,
    );
    expect(closeStageOf(dependencies, target.id, "2027-01")).toBe(
      CloseStage.closed,
    );
  });
});
