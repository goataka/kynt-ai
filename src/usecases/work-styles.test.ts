import {
  testEmployees,
  testMonthlyCloses,
  testWorkStyles,
} from "../demo/test-data";
import type { Employee } from "../domain/employee";
import { saveEmployee } from "./employees";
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
      }),
    ).toThrow("締めた月");
    saveWorkStyle(dependencies, byId("E002"), { ...w01, name: "日勤" });
    expect(
      dependencies.repositories.workStyles.list().find(({ id }) => id === "W01")
        ?.name,
    ).toBe("日勤");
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
