import { testEmployees, testWorkStyles } from "../demo/test-data";
import { closingPeriodOf } from "../domain/closing";
import type { Employee } from "../domain/employee";
import { WorkStyleKind, type WorkStyle } from "../domain/work-style";
import { saveEmployee } from "./employees";
import { previousShiftMonthOf, saveShiftMonth, shiftMonthOf } from "./shifts";
import { createTestDependencies } from "./test-dependencies";
import { monthlyTimesheetOf } from "./timesheet";
import { saveWorkStyle } from "./work-styles";

const byId = (id: string): Employee => {
  const found = testEmployees.find((e) => e.id === id);
  if (!found) throw new Error(id);
  return found;
};

// 宿泊の施設の勤務形態。番号は W06（早番 P1、遅番 P2、夜勤 P3）と同じに振る
const hotel: WorkStyle = {
  ...(testWorkStyles.find(({ id }) => id === "W06") as WorkStyle),
  id: "W99",
  name: "宿泊の分割勤務",
  kind: WorkStyleKind.shift,
  patterns: [
    {
      id: "P1",
      name: "朝夕分割",
      startTime: "06:30",
      endTime: "20:30",
      breakMinutes: 360,
    },
    {
      id: "P2",
      name: "日勤",
      startTime: "09:00",
      endTime: "18:00",
      breakMinutes: 60,
    },
    {
      id: "P3",
      name: "宿直",
      startTime: "17:00",
      endTime: "09:00",
      breakMinutes: 480,
    },
  ],
};

function setup() {
  const context = createTestDependencies("2026-12-14T00:00:00Z");
  const { repositories } = context.dependencies;
  testEmployees.forEach((e) => repositories.employees.save(e));
  testWorkStyles.forEach((w) => repositories.workStyles.save(w));
  repositories.workStyles.save(hotel);
  const { closingDay } = repositories.settings.get();
  const january = closingPeriodOf("2027-01", closingDay);
  return { ...context, january };
}

const current = (dependencies: ReturnType<typeof setup>["dependencies"]) =>
  dependencies.repositories.employees
    .list()
    .find(({ id }) => id === "E009") as Employee;

describe("勤務形態を変えた後のシフトの割り当て", () => {
  it("AC-B39 D-067 勤務形態を変えると、前の勤務形態で割り当てた日は新しい勤務形態の同じ番号のパターンに読み替えず、割り当て直しを知らせる", () => {
    const { dependencies, january } = setup();
    // 12月と1月に、W06 の夜勤（P3）を割り当てる
    saveShiftMonth(dependencies, byId("E008"), {
      employeeId: "E009",
      month: "2026-12",
      patternIds: { "2026-12-10": "P3" },
    });
    saveShiftMonth(dependencies, byId("E008"), {
      employeeId: "E009",
      month: "2027-01",
      patternIds: { [january.first]: "P3" },
    });
    // 1月の期間の初日から、宿泊の勤務形態に変える
    saveEmployee(dependencies, byId("E002"), {
      ...byId("E009"),
      workStyleChanges: [{ from: january.first, workStyleId: "W99" }],
    });
    const employee = current(dependencies);

    const after = monthlyTimesheetOf(dependencies, employee, "2027-01");
    expect(after.patternOn(january.first)).toBeUndefined();
    const month = shiftMonthOf(dependencies, employee, "2027-01");
    expect(month.staleDates).toEqual([january.first]);
    expect(
      month.days.find(({ date }) => date === january.first)?.patternId,
    ).toBe("");
    // 変更の前の月は、前の勤務形態の夜勤のまま
    const before = monthlyTimesheetOf(dependencies, employee, "2026-12");
    expect(before.patternOn("2026-12-10")?.name).toBe("夜勤");

    // 割り当て直すと、新しい勤務形態のパターンとして使い、知らせは消える
    saveShiftMonth(dependencies, byId("E008"), {
      employeeId: "E009",
      month: "2027-01",
      patternIds: { [january.first]: "P2" },
    });
    expect(
      monthlyTimesheetOf(
        dependencies,
        current(dependencies),
        "2027-01",
      ).patternOn(january.first)?.name,
    ).toBe("日勤");
    expect(
      shiftMonthOf(dependencies, current(dependencies), "2027-01").staleDates,
    ).toEqual([]);
  });

  it("AC-B39 勤務形態を残す前の割り当ては推測で直さず、変更の後の日なら確かめが要る日として知らせる", () => {
    const { dependencies, january } = setup();
    saveEmployee(dependencies, byId("E002"), {
      ...byId("E009"),
      workStyleChanges: [{ from: january.first, workStyleId: "W99" }],
    });
    // 前の版で保存した割り当て（勤務形態を持たない）
    dependencies.repositories.shiftAssignments.save({
      id: `E009:${january.first}`,
      employeeId: "E009",
      date: january.first,
      patternId: "P3",
    });
    const employee = current(dependencies);
    const month = shiftMonthOf(dependencies, employee, "2027-01");
    expect(month.ambiguousDates).toEqual([january.first]);
    expect(month.staleDates).toEqual([]);
    expect(
      monthlyTimesheetOf(dependencies, employee, "2027-01").patternOn(
        january.first,
      )?.name,
    ).toBe("宿直");
  });

  it("AC-B39 勤務パターンを外す時は、その勤務形態で割り当てた日だけを数える", () => {
    const { dependencies } = setup();
    saveShiftMonth(dependencies, byId("E008"), {
      employeeId: "E009",
      month: "2026-12",
      patternIds: { "2026-12-10": "P3" },
    });
    const { closingDay } = dependencies.repositories.settings.get();
    saveEmployee(dependencies, byId("E002"), {
      ...byId("E009"),
      workStyleChanges: [
        {
          from: closingPeriodOf("2027-01", closingDay).first,
          workStyleId: "W99",
        },
      ],
    });
    // W06 の夜勤の割り当てがあっても、W99 の宿直は外せる
    expect(() =>
      saveWorkStyle(dependencies, byId("E002"), {
        ...hotel,
        patterns: hotel.patterns?.filter(({ id }) => id !== "P3"),
      }),
    ).not.toThrow();
  });
});

describe("前の月の続きから繰り返す時の前の月の割り当て", () => {
  it("AC-B42 D-067 前の月と勤務形態が同じ人は前の月の日ごとのパターンを返し、勤務形態が変わった人には返さない", () => {
    const { dependencies, january } = setup();
    const december = closingPeriodOf(
      "2026-12",
      dependencies.repositories.settings.get().closingDay,
    );
    saveShiftMonth(dependencies, byId("E008"), {
      employeeId: "E009",
      month: "2026-12",
      patternIds: { [december.last]: "P3" },
    });
    const same = previousShiftMonthOf(
      dependencies,
      current(dependencies),
      "2027-01",
    );
    expect(same?.at(-1)).toBe("P3");

    saveEmployee(dependencies, byId("E002"), {
      ...byId("E009"),
      workStyleChanges: [{ from: january.first, workStyleId: "W99" }],
    });
    expect(
      previousShiftMonthOf(dependencies, current(dependencies), "2027-01"),
    ).toBeUndefined();
  });
});
