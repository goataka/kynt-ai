import {
  testEmployees,
  testMonthlyCloses,
  testWorkStyles,
} from "../demo/test-data";
import type { Employee } from "../domain/employee";
import { saveEmployee } from "./employees";
import { recordPunch } from "./punch";
import { leaveSummaryOf } from "./leave";
import { createTestDependencies } from "./test-dependencies";
import { monthlyTimesheetOf } from "./timesheet";
import { saveWorkStyle, WorkStyleRuleError } from "./work-styles";

function setup() {
  const { dependencies } = createTestDependencies("2026-12-14T00:00:00Z");
  testEmployees.forEach((e) => dependencies.repositories.employees.save(e));
  testWorkStyles.forEach((w) => dependencies.repositories.workStyles.save(w));
  testMonthlyCloses.forEach((c) =>
    dependencies.repositories.monthlyCloses.save(c),
  );
  return dependencies;
}

const byId = (id: string): Employee => {
  const found = testEmployees.find((e) => e.id === id);
  if (!found) throw new Error(id);
  return found;
};

describe("勤務形態の管理", () => {
  it("AC-B01 AC-B09 B-01 B-06 人事が短時間の勤務形態を足すと、監査ログに残る", () => {
    const dependencies = setup();

    saveWorkStyle(dependencies, byId("E002"), {
      id: "W10",
      name: "短時間（5時間）",
      kind: "fixed",
      scheduledMinutes: 300,
      deemedMinutes: 0,
    });

    expect(
      dependencies.repositories.workStyles.list().map(({ id }) => id),
    ).toContain("W10");
    expect(dependencies.repositories.auditLogs.list()).toMatchObject([
      { action: "workStyle.create", targetId: "W10" },
    ]);
  });

  it("AC-B13 B-01 上長は勤務形態を登録できない", () => {
    expect(() =>
      saveWorkStyle(setup(), byId("E003"), {
        id: "W10",
        name: "x",
        kind: "fixed",
        scheduledMinutes: 300,
        deemedMinutes: 0,
      }),
    ).toThrow(WorkStyleRuleError);
  });

  it("AC-B12 G-02 締めた月がある人の勤務形態は、時間を変えられず、名前は変えられる", () => {
    const dependencies = setup();
    const w01 = testWorkStyles.find(({ id }) => id === "W01")!;

    expect(() =>
      saveWorkStyle(dependencies, byId("E002"), {
        ...w01,
        scheduledMinutes: 420,
        endTime: "17:00",
      }),
    ).toThrow("締めた月");
    saveWorkStyle(dependencies, byId("E002"), { ...w01, name: "日勤" });
    expect(
      dependencies.repositories.workStyles.list().find(({ id }) => id === "W01")
        ?.name,
    ).toBe("日勤");
  });

  it("L-14 締めた月がある人の勤務形態は、週の日数を変えられない", () => {
    const dependencies = setup();
    const w01 = testWorkStyles.find(({ id }) => id === "W01")!;

    expect(() =>
      saveWorkStyle(dependencies, byId("E002"), {
        ...w01,
        weeklyWorkDays: 3,
      }),
    ).toThrow("締めた月");
  });
});

describe("勤務形態の変更の適用日", () => {
  it("AC-B10 B-09 固定時間の人を2027-01-01からフレックスに変えると、適用日からの期間は新しい勤務形態で計算し、前の期間は前のまま", () => {
    const dependencies = setup();

    saveEmployee(dependencies, byId("E002"), {
      ...byId("E004"),
      workStyleChanges: [{ from: "2027-01-01", workStyleId: "W03" }],
    });
    const employee = dependencies.repositories.employees
      .list()
      .find(({ id }) => id === "E004")!;

    expect(monthlyTimesheetOf(dependencies, employee, "2026-12").style.id).toBe(
      "W01",
    );
    expect(monthlyTimesheetOf(dependencies, employee, "2027-01").style.id).toBe(
      "W03",
    );
    expect(
      dependencies.repositories.auditLogs
        .list()
        .some(
          ({ action, targetId }) =>
            action === "employee.update" && targetId === "E004",
        ),
    ).toBe(true);
  });

  it.each([
    ["期間の初日でない", "2027-01-15", "初日"],
    ["締めた月に入る", "2026-11-01", "締めた月"],
  ])("AC-B11 AC-B12 B-09 適用日が%s時は登録しない", (_, from, word) => {
    const dependencies = setup();

    expect(() =>
      saveEmployee(dependencies, byId("E002"), {
        ...byId("E004"),
        workStyleChanges: [{ from, workStyleId: "W05" }],
      }),
    ).toThrow(word);
  });

  it("L-21 AC-B12 B-09 適用日が締めた月より前でも、締めた月に効く変更は足せない。E004 は11月を締め、10月は締めていない", () => {
    const dependencies = setup();

    expect(() =>
      saveEmployee(dependencies, byId("E002"), {
        ...byId("E004"),
        workStyleChanges: [{ from: "2026-10-01", workStyleId: "W05" }],
      }),
    ).toThrow(/2026-10-01 からの勤務形態の変更は、締めた月（2026-11分）/);
    const employee = dependencies.repositories.employees
      .list()
      .find(({ id }) => id === "E004")!;
    expect(monthlyTimesheetOf(dependencies, employee, "2026-11").style.id).toBe(
      "W01",
    );
  });

  it("L-21 AC-B12 B-09 締めた月に効いている変更は、適用日が締めた月より前でも外せない", () => {
    const dependencies = setup();
    dependencies.repositories.employees.save({
      ...byId("E004"),
      workStyleChanges: [{ from: "2026-10-01", workStyleId: "W05" }],
    });

    expect(() =>
      saveEmployee(dependencies, byId("E002"), {
        ...byId("E004"),
        workStyleChanges: [],
      }),
    ).toThrow(/締めた月（2026-11分）/);
  });

  it("L-21 AC-B12 B-09 次の変更が締めた月より前にあり、締めた月に効かない変更は足せる", () => {
    const dependencies = setup();
    dependencies.repositories.employees.save({
      ...byId("E004"),
      workStyleChanges: [{ from: "2026-11-01", workStyleId: "W02" }],
    });

    saveEmployee(dependencies, byId("E002"), {
      ...byId("E004"),
      workStyleChanges: [
        { from: "2026-10-01", workStyleId: "W05" },
        { from: "2026-11-01", workStyleId: "W02" },
      ],
    });
    const employee = dependencies.repositories.employees
      .list()
      .find(({ id }) => id === "E004")!;
    expect(monthlyTimesheetOf(dependencies, employee, "2026-10").style.id).toBe(
      "W05",
    );
    expect(monthlyTimesheetOf(dependencies, employee, "2026-11").style.id).toBe(
      "W02",
    );
  });

  it("AC-B12 B-09 締めた月がある人の最初の勤務形態は変えられない", () => {
    const dependencies = setup();

    expect(() =>
      saveEmployee(dependencies, byId("E002"), {
        ...byId("E004"),
        workStyleId: "W02",
      }),
    ).toThrow("最初の勤務形態");
  });
});

describe("勤務形態の登録と計算（受け入れ基準の補強）", () => {
  const dayShift = {
    id: "W10",
    name: "日勤（試し）",
    kind: "fixed",
    scheduledMinutes: 480,
    deemedMinutes: 0,
    startTime: "09:00",
    endTime: "18:00",
    breakMinutes: 60,
  } as const;

  it("AC-B01 B-01 I-01 固定時間 9:00〜18:00、休憩60分、所定8時間を登録すると、監査ログに変更前と変更後が残る", () => {
    const dependencies = setup();

    saveWorkStyle(dependencies, byId("E002"), dayShift);
    saveWorkStyle(dependencies, byId("E002"), {
      ...dayShift,
      name: "日勤（試し2）",
    });

    expect(
      dependencies.repositories.workStyles
        .list()
        .find(({ id }) => id === "W10"),
    ).toMatchObject({ scheduledMinutes: 480, breakMinutes: 60 });
    expect(dependencies.repositories.auditLogs.list()).toMatchObject([
      {
        action: "workStyle.create",
        actorId: "E002",
        targetId: "W10",
        before: "",
        after:
          "日勤（試し）、固定時間、所定 8時間、週5日、09:00から18:00、休憩60分",
      },
      {
        action: "workStyle.update",
        targetId: "W10",
        before:
          "日勤（試し）、固定時間、所定 8時間、週5日、09:00から18:00、休憩60分",
        after:
          "日勤（試し2）、固定時間、所定 8時間、週5日、09:00から18:00、休憩60分",
      },
    ]);
  });

  it("AC-B09 AC-C02 B-06 所定6時間の勤務形態を割り当てた人だけ、9:00〜18:00、休憩60分で所定外が2時間になる", () => {
    const { dependencies, setNow } = createTestDependencies(
      "2027-01-04T00:00:00Z",
    );
    testEmployees.forEach((e) => dependencies.repositories.employees.save(e));
    testWorkStyles.forEach((w) => dependencies.repositories.workStyles.save(w));
    saveWorkStyle(dependencies, byId("E002"), {
      id: "W11",
      name: "短時間（6時間）",
      kind: "fixed",
      scheduledMinutes: 360,
      deemedMinutes: 0,
    });
    const newcomer = (id: string, workStyleId: string): Employee => ({
      id,
      name: `試験 ${id}`,
      department: "開発",
      managerId: "E003",
      delegateId: undefined,
      roles: ["employee"],
      hireDate: "2027-01-04",
      workStyleId,
    });
    saveEmployee(dependencies, byId("E002"), newcomer("E012", "W11"));
    saveEmployee(dependencies, byId("E002"), newcomer("E013", "W01"));
    // 火曜 2027-01-05 の 9:00〜18:00、休憩 12:00〜13:00（日本の時刻）
    const workDay = (employeeId: string) =>
      (
        [
          ["clockIn", "2027-01-05T00:00:00Z"],
          ["breakStart", "2027-01-05T03:00:00Z"],
          ["breakEnd", "2027-01-05T04:00:00Z"],
          ["clockOut", "2027-01-05T09:00:00Z"],
        ] as const
      ).forEach(([kind, instant]) => {
        setNow(instant);
        recordPunch(dependencies, { employeeId, kind, location: "office" });
      });
    workDay("E012");
    workDay("E013");
    setNow("2027-01-06T00:00:00Z");
    const monthOf = (id: string) => {
      const employee = dependencies.repositories.employees
        .list()
        .find((e) => e.id === id)!;
      return monthlyTimesheetOf(dependencies, employee, "2027-01").result;
    };

    expect(monthOf("E012")).toMatchObject({
      actualMinutes: 480,
      scheduledExcessMinutes: 120,
      legalOvertimeMinutes: 0,
    });
    expect(monthOf("E013")).toMatchObject({
      actualMinutes: 480,
      scheduledExcessMinutes: 0,
      legalOvertimeMinutes: 0,
    });
  });

  it("AC-B13 J-01 従業員の権限だけの人は勤務形態を保存できない", () => {
    const dependencies = setup();

    expect(() => saveWorkStyle(dependencies, byId("E004"), dayShift)).toThrow(
      WorkStyleRuleError,
    );
    expect(dependencies.repositories.workStyles.list()).toHaveLength(
      testWorkStyles.length,
    );
    expect(dependencies.repositories.auditLogs.list()).toEqual([]);
  });
});

describe("勤務形態の登録（受け入れ確認2の補強）", () => {
  const base = {
    id: "W10",
    name: "日勤（試し）",
    kind: "fixed",
    scheduledMinutes: 480,
    deemedMinutes: 0,
    startTime: "09:00",
    endTime: "18:00",
    breakMinutes: 60,
  } as const;

  it.each([
    ["AC-B02", { scheduledMinutes: 420 }, "合いません"],
    [
      "AC-B03",
      { scheduledMinutes: 481, startTime: undefined, endTime: undefined },
      "8時間まで",
    ],
    [
      "AC-B04",
      { scheduledMinutes: 420, endTime: "16:30", breakMinutes: 30 },
      "休憩を45分以上",
    ],
    [
      "AC-B07",
      {
        kind: "discretionary",
        deemedMinutes: 0,
        startTime: undefined,
        endTime: undefined,
      },
      "みなし時間",
    ],
  ] as const)(
    "%s B-01 人事が誤った勤務形態を保存しようとすると、理由を出して断り、勤務形態も監査ログも変えない",
    (_, change, word) => {
      const dependencies = setup();

      expect(() =>
        saveWorkStyle(dependencies, byId("E002"), { ...base, ...change }),
      ).toThrow(word);
      expect(dependencies.repositories.workStyles.list()).toHaveLength(
        testWorkStyles.length,
      );
      expect(dependencies.repositories.auditLogs.list()).toEqual([]);
    },
  );

  it("AC-B13 B-01 J-01 システム管理者も勤務形態を登録でき、監査ログに残る", () => {
    const dependencies = setup();

    saveWorkStyle(dependencies, byId("E001"), base);

    expect(dependencies.repositories.auditLogs.list()).toMatchObject([
      { action: "workStyle.create", actorId: "E001", targetId: "W10" },
    ]);
  });

  it("AC-B08 AC-C11 B-05 管理監督者 E003 の勤務表は、法定外を計算せず、実労働と深夜は出て、年次有給休暇の残りも出る", () => {
    const { dependencies, setNow } = createTestDependencies(
      "2027-01-05T00:00:00Z",
    );
    testEmployees.forEach((e) => dependencies.repositories.employees.save(e));
    testWorkStyles.forEach((w) => dependencies.repositories.workStyles.save(w));
    // 火曜 2027-01-05 の 9:00〜23:00、休憩 12:00〜13:00（日本の時刻）
    (
      [
        ["clockIn", "2027-01-05T00:00:00Z"],
        ["breakStart", "2027-01-05T03:00:00Z"],
        ["breakEnd", "2027-01-05T04:00:00Z"],
        ["clockOut", "2027-01-05T14:00:00Z"],
      ] as const
    ).forEach(([kind, instant]) => {
      setNow(instant);
      recordPunch(dependencies, {
        employeeId: "E003",
        kind,
        location: "office",
      });
    });
    setNow("2027-01-06T00:00:00Z");
    const manager = byId("E003");

    expect(
      monthlyTimesheetOf(dependencies, manager, "2027-01").result,
    ).toMatchObject({
      actualMinutes: 13 * 60,
      legalOvertimeMinutes: 0,
      nightMinutes: 60,
    });
    expect(
      leaveSummaryOf(dependencies, manager).balance.remaining,
    ).toBeGreaterThan(0);
  });
});
