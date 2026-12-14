import { testEmployees, testWorkStyles } from "../demo/test-data";
import type { Employee } from "../domain/employee";
import { DayType } from "../domain/calendar";
import { WorkStyleKind, type WorkStyle } from "../domain/work-style";
import {
  saveShiftMonth,
  shiftEmployeesFor,
  shiftMonthOf,
  ShiftRuleError,
} from "./shifts";
import { createTestDependencies } from "./test-dependencies";
import { monthlyTimesheetOf } from "./timesheet";
import { saveWorkStyle, WorkStyleRuleError } from "./work-styles";

/*
 * 1か月単位の変形の割り当てと勤務表。要件 B-07
 * E011 は店舗で、上長は E008。テストの中だけ、勤務形態を W91（変形）にする
 */
const variable: WorkStyle = {
  id: "W91",
  name: "変形（店舗）",
  kind: WorkStyleKind.variableMonthly,
  scheduledMinutes: 480,
  deemedMinutes: 0,
  patterns: [
    {
      id: "L",
      name: "長い日",
      startTime: "08:00",
      endTime: "19:00",
      breakMinutes: 60,
    },
    {
      id: "S",
      name: "短い日",
      startTime: "10:00",
      endTime: "16:00",
      breakMinutes: 0,
    },
  ],
};

const byId = (id: string): Employee => {
  const found = testEmployees.find((e) => e.id === id);
  if (!found) throw new Error(id);
  return found;
};

function setup(now = "2026-11-20T00:00:00Z") {
  const context = createTestDependencies(now);
  const { repositories } = context.dependencies;
  testWorkStyles.forEach((w) => repositories.workStyles.save(w));
  repositories.workStyles.save(variable);
  testEmployees.forEach((e) =>
    repositories.employees.save(
      e.id === "E011" ? { ...e, workStyleId: "W91" } : e,
    ),
  );
  const target: Employee = { ...byId("E011"), workStyleId: "W91" };
  return { ...context, target };
}

const decemberDates = Array.from(
  { length: 31 },
  (_, i) => `2026-12-${String(i + 1).padStart(2, "0")}`,
);

describe("1か月単位の変形の勤務形態（B-07）", () => {
  it("L-13 AC-B16 勤務パターンは16時間まで。シフトは今のまま8時間まで", () => {
    const { dependencies } = setup();
    const long = (hours: number) => ({
      id: "X",
      name: "長い",
      startTime: "05:00",
      endTime: `${String(5 + hours + 1).padStart(2, "0")}:00`,
      breakMinutes: 60,
    });

    expect(() =>
      saveWorkStyle(dependencies, byId("E002"), {
        ...variable,
        patterns: [long(16)],
      }),
    ).not.toThrow();
    expect(() =>
      saveWorkStyle(dependencies, byId("E002"), {
        ...variable,
        patterns: [long(17)],
      }),
    ).toThrow("1分から16時間まで");
    const shift = testWorkStyles.find(({ id }) => id === "W06") as WorkStyle;
    expect(() =>
      saveWorkStyle(dependencies, byId("E002"), {
        ...shift,
        patterns: [long(9)],
      }),
    ).toThrow(WorkStyleRuleError);
  });
});

describe("1か月単位の変形の割り当て（B-07）", () => {
  it("L-13 AC-B17 上長のシフトの画面に、変形の人も出る。総枠と所定の合計を返す", () => {
    const { dependencies, target } = setup();

    expect(
      shiftEmployeesFor(dependencies, byId("E008"), "2026-12").map(
        ({ id }) => id,
      ),
    ).toContain("E011");
    expect(shiftMonthOf(dependencies, target, "2026-12").variable).toEqual({
      frameMinutes: 10628,
      scheduledMinutes: 0,
    });
  });

  it("L-13 期間が始まる前なら割り当てられ、割り当ての無い日は所定0、所定休日に割り当てた日は勤務日になる", () => {
    const { dependencies, setNow, target } = setup();
    saveShiftMonth(dependencies, byId("E008"), {
      employeeId: "E011",
      month: "2026-12",
      patternIds: { "2026-12-04": "L", "2026-12-05": "S" },
    });
    setNow("2027-01-05T00:00:00Z");

    const { styleOn, result } = monthlyTimesheetOf(
      dependencies,
      target,
      "2026-12",
    );
    expect(styleOn("2026-12-04").scheduledMinutes).toBe(600);
    expect(styleOn("2026-12-07").scheduledMinutes).toBe(0);
    const dayTypeOn = (date: string) =>
      result.days.find((d) => d.date === date)?.dayType;
    expect(dayTypeOn("2026-12-05")).toBe(DayType.workday);
    expect(dayTypeOn("2026-12-12")).toBe(DayType.scheduledHoliday);
    expect(dayTypeOn("2026-12-06")).toBe(DayType.legalHoliday);
  });

  it("L-13 AC-B17 所定の合計が総枠を超える割り当ては保存しない", () => {
    const { dependencies, target } = setup();
    const allLong = Object.fromEntries(
      decemberDates.map((date) => [date, "L"]),
    );

    expect(() =>
      saveShiftMonth(dependencies, byId("E008"), {
        employeeId: "E011",
        month: "2026-12",
        patternIds: allLong,
      }),
    ).toThrow("総枠の177時間8分を超えます");
    expect(
      shiftMonthOf(dependencies, target, "2026-12").variable?.scheduledMinutes,
    ).toBe(0);
  });

  it("L-13 AC-B18 期間が始まった後は、その期間の割り当てを変えられない。次の期間は変えられる", () => {
    const { dependencies } = setup("2026-12-01T00:00:00Z");

    expect(() =>
      saveShiftMonth(dependencies, byId("E008"), {
        employeeId: "E011",
        month: "2026-12",
        patternIds: { "2026-12-10": "S" },
      }),
    ).toThrow(ShiftRuleError);
    expect(
      saveShiftMonth(dependencies, byId("E008"), {
        employeeId: "E011",
        month: "2027-01",
        patternIds: { "2027-01-04": "S" },
      }),
    ).toBe(1);
  });
});
