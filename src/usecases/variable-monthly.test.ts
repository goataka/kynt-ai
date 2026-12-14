import { testEmployees, testWorkStyles } from "../demo/test-data";
import type { Employee } from "../domain/employee";
import { DayType } from "../domain/calendar";
import { OvertimeAlertKind } from "../domain/overtime-agreement";
import { WorkStyleKind, type WorkStyle } from "../domain/work-style";
import {
  saveShiftMonth,
  shiftEmployeesFor,
  shiftMonthOf,
  ShiftRuleError,
} from "./shifts";
import { noticesFor } from "./notices";
import { monthlyOvertimeOf, overtimeReportOf } from "./overtime";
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
    expect(
      shiftMonthOf(dependencies, target, "2026-12").variable,
    ).toMatchObject({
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

/*
 * 受け入れ確認3の補強。基準の文の数字と境界で確かめる
 * 所定の合計を1分単位で合わせるため、480分、69分、68分の勤務パターンを持つ変形の勤務形態 W92 を使う
 */
const exact: WorkStyle = {
  id: "W92",
  name: "変形（合計の確かめ）",
  kind: WorkStyleKind.variableMonthly,
  scheduledMinutes: 480,
  deemedMinutes: 0,
  patterns: [
    {
      id: "D",
      name: "8時間",
      startTime: "09:00",
      endTime: "18:00",
      breakMinutes: 60,
    },
    {
      id: "M69",
      name: "69分",
      startTime: "09:00",
      endTime: "10:09",
      breakMinutes: 0,
    },
    {
      id: "M68",
      name: "68分",
      startTime: "09:00",
      endTime: "10:08",
      breakMinutes: 0,
    },
  ],
};

function setupExact(now: string) {
  const context = createTestDependencies(now);
  const { repositories } = context.dependencies;
  testWorkStyles.forEach((w) => repositories.workStyles.save(w));
  repositories.workStyles.save(exact);
  testEmployees.forEach((e) =>
    repositories.employees.save(
      e.id === "E011" ? { ...e, workStyleId: "W92" } : e,
    ),
  );
  return context;
}

/** 12月の1日から22日に8時間（176時間）を割り当て、23日に last の勤務パターンを割り当てる */
const twentyTwoDaysAnd = (last: string) => ({
  employeeId: "E011",
  month: "2026-12",
  patternIds: {
    ...Object.fromEntries(decemberDates.slice(0, 22).map((d) => [d, "D"])),
    "2026-12-23": last,
  },
});

describe("1か月単位の変形の基準の数字（受け入れ確認3の補強）", () => {
  it("L-13 AC-B16 変形の勤務形態に、所定10時間の勤務パターンは登録でき、16時間1分は登録しない", () => {
    const { dependencies } = setup();
    const pattern = (endTime: string) => ({
      id: "X",
      name: "長い日",
      startTime: "05:00",
      endTime,
      breakMinutes: 60,
    });

    expect(() =>
      saveWorkStyle(dependencies, byId("E002"), {
        ...variable,
        patterns: [pattern("16:00")],
      }),
    ).not.toThrow();
    expect(
      dependencies.repositories.workStyles.list().find(({ id }) => id === "W91")
        ?.patterns,
    ).toEqual([pattern("16:00")]);
    expect(() =>
      saveWorkStyle(dependencies, byId("E002"), {
        ...variable,
        patterns: [pattern("22:01")],
      }),
    ).toThrow("労働時間（961分）は、1分から16時間までにしてください");
  });

  it("L-13 AC-B17 31日の期間で所定の合計が177時間9分なら保存せず、総枠177時間8分と所定の合計を出す。177時間8分ちょうどは保存する", () => {
    const { dependencies } = setupExact("2026-11-20T00:00:00Z");
    const target: Employee = { ...byId("E011"), workStyleId: "W92" };

    expect(() =>
      saveShiftMonth(dependencies, byId("E008"), twentyTwoDaysAnd("M69")),
    ).toThrow(
      "所定の合計177時間9分が、総枠の177時間8分を超えます（労働基準法第32条の2）。",
    );
    expect(
      dependencies.repositories.shiftAssignments.listByEmployee("E011"),
    ).toEqual([]);

    expect(
      saveShiftMonth(dependencies, byId("E008"), twentyTwoDaysAnd("M68")),
    ).toBe(23);
    expect(
      shiftMonthOf(dependencies, target, "2026-12").variable,
    ).toMatchObject({
      frameMinutes: 10628,
      scheduledMinutes: 10628,
    });
  });

  it("L-13 AC-B18 期間の初日の0時（日本の時刻）からは割り当てを変えられず、理由を出す。前の日の23時59分までは変えられる", () => {
    const { dependencies, setNow } = setupExact("2026-11-30T14:59:00Z");

    expect(
      saveShiftMonth(dependencies, byId("E008"), {
        employeeId: "E011",
        month: "2026-12",
        patternIds: { "2026-12-10": "D" },
      }),
    ).toBe(1);

    setNow("2026-11-30T15:00:00Z");
    expect(() =>
      saveShiftMonth(dependencies, byId("E008"), {
        employeeId: "E011",
        month: "2026-12",
        patternIds: { "2026-12-11": "D" },
      }),
    ).toThrow(
      "変形期間（2026-12-01から2026-12-31）が始まったので、この期間の割り当ては変えられません（労働基準法第32条の2）。",
    );
    setNow("2026-12-20T00:00:00Z");
    expect(() =>
      saveShiftMonth(dependencies, byId("E008"), {
        employeeId: "E011",
        month: "2026-12",
        patternIds: { "2026-12-10": "" },
      }),
    ).toThrow(ShiftRuleError);
    expect(
      dependencies.repositories.shiftAssignments
        .listByEmployee("E011")
        .map(({ date }) => date),
    ).toEqual(["2026-12-10"]);
  });

  it("L-13 L-04 AC-B22 変形の人の月の法定外が36時間に達すると、AC-F01 と同じに本人、上長、人事に予告を出す", () => {
    const { dependencies, setNow, target } = setup();
    // 所定6時間の日を18日割り当て、どの日も休憩60分で10時間働く。日の基準8時間を超えた2時間ずつが法定外
    // 期間の端の週（12/1から12/5、12/27から12/31）は、按分した基準28時間34分を超えない日数にする
    const workdays = [
      ...["01", "02", "03"],
      ...["07", "08", "09", "10", "11"],
      ...["14", "15", "16", "17", "18"],
      ...["21", "22", "23", "24", "28"],
    ].map((day) => `2026-12-${day}`);
    saveShiftMonth(dependencies, byId("E008"), {
      employeeId: "E011",
      month: "2026-12",
      patternIds: Object.fromEntries(workdays.map((d) => [d, "S"])),
    });
    workdays.forEach((date) =>
      (
        [
          ["clockIn", "08:00"],
          ["breakStart", "12:00"],
          ["breakEnd", "13:00"],
          ["clockOut", "19:00"],
        ] as const
      ).forEach(([kind, time]) =>
        dependencies.repositories.punches.append({
          id: `E011-${date}-${kind}`,
          employeeId: "E011",
          kind,
          location: "office",
          punchedAt: new Date(`${date}T${time}:00+09:00`).toISOString(),
        }),
      ),
    );
    setNow("2027-01-05T00:00:00Z");

    const report = overtimeReportOf(dependencies, target, "2026-12");
    expect(monthlyOvertimeOf(dependencies, target, "2026-12")).toMatchObject({
      legalOvertimeMinutes: 36 * 60,
    });
    expect(report.status?.alerts.map((a) => a.kind)).toEqual([
      OvertimeAlertKind.monthlyNear,
    ]);
    const warningsTo = (viewerId: string) =>
      noticesFor(dependencies, byId(viewerId)).filter(
        (n) => n.employeeId === "E011" && n.level === "warning",
      );
    expect(warningsTo("E011")).toHaveLength(1);
    expect(warningsTo("E008")).toHaveLength(1);
    expect(warningsTo("E002")).toHaveLength(1);
    expect(warningsTo("E001")).toHaveLength(0);
  });
});

describe("1か月単位の変形の勤務パターンの時間を変える（受け入れ確認3で直した）", () => {
  const longer = (
    style: WorkStyle,
    id: string,
    endTime: string,
  ): WorkStyle => ({
    ...style,
    patterns: style.patterns?.map((p) => (p.id === id ? { ...p, endTime } : p)),
  });

  it("L-13 AC-B18 始まった変形期間に割り当てた勤務パターンは、時間を変えられず理由を出す。名前は変えられる", () => {
    const { dependencies, setNow } = setup();
    saveShiftMonth(dependencies, byId("E008"), {
      employeeId: "E011",
      month: "2026-12",
      patternIds: { "2026-12-04": "L" },
    });
    setNow("2026-12-10T00:00:00Z");

    expect(() =>
      saveWorkStyle(dependencies, byId("E002"), longer(variable, "L", "20:00")),
    ).toThrow(
      "勤務パターン「長い日」は、始まった変形期間（2026-12-01から2026-12-31）に割り当てているので、時間を変えられません（労働基準法第32条の2）。",
    );
    expect(
      dependencies.repositories.workStyles.list().find(({ id }) => id === "W91")
        ?.patterns?.[0]?.endTime,
    ).toBe("19:00");
    expect(() =>
      saveWorkStyle(dependencies, byId("E002"), {
        ...variable,
        patterns: variable.patterns?.map((p) =>
          p.id === "L" ? { ...p, name: "長い日（店舗）" } : p,
        ),
      }),
    ).not.toThrow();
  });

  it("L-13 AC-B17 まだ始まっていない期間の所定の合計が、時間を変えると総枠を超える時は変えられない。超えなければ変えられる", () => {
    const { dependencies } = setupExact("2026-11-20T00:00:00Z");
    saveShiftMonth(dependencies, byId("E008"), twentyTwoDaysAnd("M68"));

    expect(() =>
      saveWorkStyle(dependencies, byId("E002"), longer(exact, "M68", "10:09")),
    ).toThrow(
      "勤務パターン「68分」の時間を変えると、試験 竹さんの変形期間（2026-12-01から2026-12-31）の所定の合計177時間9分が、総枠の177時間8分を超えます（労働基準法第32条の2）。",
    );
    expect(() =>
      saveWorkStyle(dependencies, byId("E002"), longer(exact, "M68", "10:07")),
    ).not.toThrow();
  });
});
