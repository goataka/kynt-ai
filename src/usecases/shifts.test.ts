import {
  testEmployees,
  testMonthlyCloses,
  testWorkStyles,
} from "../demo/test-data";
import type { Employee } from "../domain/employee";
import type { WorkStyle } from "../domain/work-style";
import { recordPunch } from "./punch";
import {
  saveShiftMonth,
  shiftEmployeesFor,
  shiftMonthOf,
  ShiftRuleError,
} from "./shifts";
import { createTestDependencies } from "./test-dependencies";
import { monthlyTimesheetOf } from "./timesheet";
import { saveWorkStyle, WorkStyleRuleError } from "./work-styles";

const byId = (id: string): Employee => {
  const found = testEmployees.find((e) => e.id === id);
  if (!found) throw new Error(id);
  return found;
};

const shiftStyle = (): WorkStyle => {
  const found = testWorkStyles.find(({ id }) => id === "W06");
  if (!found) throw new Error("W06");
  return found;
};

function setup() {
  const context = createTestDependencies("2026-12-14T00:00:00Z");
  const { repositories } = context.dependencies;
  testEmployees.forEach((e) => repositories.employees.save(e));
  testWorkStyles.forEach((w) => repositories.workStyles.save(w));
  return context;
}

describe("シフトの割り当て", () => {
  it("AC-B05 早番と遅番を日ごとに割り当てると、その日の所定と始業、終業がパターンになる", () => {
    const { dependencies } = setup();

    saveShiftMonth(dependencies, byId("E008"), {
      employeeId: "E009",
      month: "2026-12",
      patternIds: { "2026-12-03": "P1", "2026-12-04": "P2" },
    });

    const { styleOn, patternOn } = monthlyTimesheetOf(
      dependencies,
      byId("E009"),
      "2026-12",
    );
    expect(patternOn("2026-12-03")?.name).toBe("早番");
    expect(styleOn("2026-12-03")).toMatchObject({
      scheduledMinutes: 480,
      startTime: "07:00",
      endTime: "16:00",
    });
    expect(styleOn("2026-12-04")).toMatchObject({
      startTime: "13:00",
      endTime: "22:00",
    });
    expect(patternOn("2026-12-05")).toBeUndefined();
  });

  it("AC-B05 短いパターンを割り当てた日は、そのパターンの所定を超えた分を所定外にする", () => {
    const { dependencies, setNow } = setup();
    saveWorkStyle(dependencies, byId("E002"), {
      ...shiftStyle(),
      patterns: [
        ...(shiftStyle().patterns ?? []),
        {
          id: "P4",
          name: "短番",
          startTime: "09:00",
          endTime: "15:00",
          breakMinutes: 0,
        },
      ],
    });
    saveShiftMonth(dependencies, byId("E002"), {
      employeeId: "E009",
      month: "2026-12",
      patternIds: { "2026-12-03": "P4" },
    });
    const punch = (kind: "clockIn" | "clockOut", instant: string) => {
      setNow(instant);
      recordPunch(dependencies, {
        employeeId: "E009",
        kind,
        location: "office",
      });
    };
    // 木曜 2026-12-03 の 9:00〜17:00（日本の時刻）
    punch("clockIn", "2026-12-03T00:00:00Z");
    punch("clockOut", "2026-12-03T08:00:00Z");

    const { result } = monthlyTimesheetOf(
      dependencies,
      byId("E009"),
      "2026-12",
    );

    const day = result.days.find(({ date }) => date === "2026-12-03");
    expect(day?.scheduledExcessMinutes).toBe(120);
    expect(day?.legalOvertimeMinutes).toBe(0);
  });

  it("AC-B05 I-01 変えた日だけを、変更前と変更後で監査ログに残す", () => {
    const { dependencies } = setup();
    const input = {
      employeeId: "E009",
      month: "2026-12",
      patternIds: { "2026-12-03": "P1" },
    };
    saveShiftMonth(dependencies, byId("E008"), input);

    const changed = saveShiftMonth(dependencies, byId("E008"), {
      ...input,
      patternIds: { "2026-12-03": "P3", "2026-12-04": "" },
    });

    expect(changed).toBe(1);
    const logs = dependencies.repositories.auditLogs
      .list()
      .filter(({ action }) => action === "shift.assign");
    expect(logs).toHaveLength(2);
    expect(logs[1]).toMatchObject({
      targetId: "E009",
      detail: "2026-12-03",
      before: "早番（07:00から16:00）",
      after: "夜勤（22:00から07:00）",
    });
  });

  it("AC-B05 空にすると割り当てを外す", () => {
    const { dependencies } = setup();
    const input = { employeeId: "E009", month: "2026-12" };
    saveShiftMonth(dependencies, byId("E008"), {
      ...input,
      patternIds: { "2026-12-03": "P1" },
    });

    saveShiftMonth(dependencies, byId("E008"), {
      ...input,
      patternIds: { "2026-12-03": "" },
    });

    expect(
      dependencies.repositories.shiftAssignments.listByEmployee("E009"),
    ).toEqual([]);
  });

  it.each([
    ["ほかの部署の従業員", "E004"],
    ["本人", "E009"],
  ])("AC-B05 J-01 %sは割り当てられない", (_, actorId) => {
    const { dependencies } = setup();

    expect(() =>
      saveShiftMonth(dependencies, byId(actorId), {
        employeeId: "E009",
        month: "2026-12",
        patternIds: { "2026-12-03": "P1" },
      }),
    ).toThrow(ShiftRuleError);
  });

  it("AC-B05 シフトでない人と、無い勤務パターンは割り当てない", () => {
    const { dependencies } = setup();

    expect(() =>
      saveShiftMonth(dependencies, byId("E002"), {
        employeeId: "E004",
        month: "2026-12",
        patternIds: { "2026-12-03": "P1" },
      }),
    ).toThrow(ShiftRuleError);
    expect(() =>
      saveShiftMonth(dependencies, byId("E002"), {
        employeeId: "E009",
        month: "2026-12",
        patternIds: { "2026-12-03": "P9" },
      }),
    ).toThrow(ShiftRuleError);
  });

  it("AC-G02 締めた月のシフトは変えられない", () => {
    const { dependencies } = setup();
    dependencies.repositories.monthlyCloses.save({
      ...testMonthlyCloses[0]!,
      id: "E009-2026-11",
      employeeId: "E009",
    });

    expect(() =>
      saveShiftMonth(dependencies, byId("E002"), {
        employeeId: "E009",
        month: "2026-11",
        patternIds: { "2026-11-10": "P1" },
      }),
    ).toThrow(ShiftRuleError);
  });

  it("AC-B05 上長と代理承認者には、承認する部下のうちシフトの人だけが出る", () => {
    const { dependencies } = setup();

    expect(
      shiftEmployeesFor(dependencies, byId("E008"), "2026-12").map((e) => e.id),
    ).toEqual(["E009"]);
    expect(
      shiftEmployeesFor(dependencies, byId("E003"), "2026-12").map((e) => e.id),
    ).toEqual(["E009"]);
    expect(shiftEmployeesFor(dependencies, byId("E004"), "2026-12")).toEqual(
      [],
    );
  });

  it("AC-B05 月の日ごとの割り当てを、締めの期間の日の数だけ返す", () => {
    const { dependencies } = setup();

    const month = shiftMonthOf(dependencies, byId("E009"), "2026-12");

    expect(month.days).toHaveLength(31);
    expect(month.patterns.map(({ name }) => name)).toEqual([
      "早番",
      "遅番",
      "夜勤",
    ]);
  });

  it("AC-B12 割り当てに使っている勤務パターンは外せない", () => {
    const { dependencies } = setup();
    saveShiftMonth(dependencies, byId("E002"), {
      employeeId: "E009",
      month: "2026-12",
      patternIds: { "2026-12-03": "P1" },
    });

    expect(() =>
      saveWorkStyle(dependencies, byId("E002"), {
        ...shiftStyle(),
        patterns: shiftStyle().patterns?.filter(({ id }) => id !== "P1"),
      }),
    ).toThrow(WorkStyleRuleError);
  });

  it("AC-B12 締めた月がある人のシフトの勤務パターンの時間は変えられない。名前は変えられる", () => {
    const { dependencies } = setup();
    dependencies.repositories.monthlyCloses.save({
      ...testMonthlyCloses[0]!,
      id: "E009-2026-11",
      employeeId: "E009",
    });
    const patterns = shiftStyle().patterns ?? [];

    expect(() =>
      saveWorkStyle(dependencies, byId("E002"), {
        ...shiftStyle(),
        patterns: patterns.map((p) =>
          p.id === "P1" ? { ...p, startTime: "06:00", endTime: "15:00" } : p,
        ),
      }),
    ).toThrow(WorkStyleRuleError);
    expect(() =>
      saveWorkStyle(dependencies, byId("E002"), {
        ...shiftStyle(),
        patterns: patterns.map((p) =>
          p.id === "P1" ? { ...p, name: "朝番" } : p,
        ),
      }),
    ).not.toThrow();
  });
});
