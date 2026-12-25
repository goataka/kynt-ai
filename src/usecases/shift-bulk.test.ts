import { testEmployees, testWorkStyles } from "../demo/test-data";
import { AbsenceKind } from "../domain/absence";
import type { Employee } from "../domain/employee";
import { saveEmployee } from "./employees";
import { shiftBulkPreviewOf, shiftPlanWarningsOf } from "./shift-bulk";
import { saveShiftMonth, ShiftRuleError, shiftMonthOf } from "./shifts";
import { createTestDependencies } from "./test-dependencies";

const byId = (id: string): Employee => {
  const found = testEmployees.find((e) => e.id === id);
  if (!found) throw new Error(id);
  return found;
};

function setup() {
  const context = createTestDependencies("2026-12-14T00:00:00Z");
  const { repositories } = context.dependencies;
  testEmployees.forEach((e) => repositories.employees.save(e));
  testWorkStyles.forEach((w) => repositories.workStyles.save(w));
  return context;
}

const current = (
  dependencies: ReturnType<typeof setup>["dependencies"],
  id: string,
) =>
  dependencies.repositories.employees
    .list()
    .find((e) => e.id === id) as Employee;

describe("シフトをまとめて入れる", () => {
  it("AC-B40 同じ勤務形態の人には、変わる日と入っている割り当てを変える日を示して入れ、違う勤務形態の人には入れない", () => {
    const { dependencies } = setup();
    const hr = byId("E002");
    // E034 には、すでに 12-21 に遅番がある
    saveShiftMonth(dependencies, hr, {
      employeeId: "E034",
      month: "2026-12",
      patternIds: { "2026-12-21": "P2" },
    });
    const patternIds = { "2026-12-21": "P1", "2026-12-22": "P1" };
    const [same, other] = shiftBulkPreviewOf(
      dependencies,
      hr,
      byId("E009"),
      "2026-12",
      patternIds,
      ["E034", "E008"],
    );
    expect(same).toMatchObject({
      reason: undefined,
      changed: 2,
      overwritten: 1,
      skipped: [],
    });
    // E008 は固定時間の勤務形態で、シフトの人の一覧に出ないので入らない
    expect(other).toBeUndefined();

    saveShiftMonth(dependencies, hr, {
      employeeId: "E034",
      month: "2026-12",
      patternIds: same?.patternIds ?? {},
    });
    const days = shiftMonthOf(
      dependencies,
      current(dependencies, "E034"),
      "2026-12",
    ).days;
    expect(days.find((d) => d.date === "2026-12-21")?.patternId).toBe("P1");
  });

  it("AC-B40 勤務形態が違う人は、番号が同じでも入れられない理由を示す", () => {
    const { dependencies } = setup();
    const hr = byId("E002");
    // E035 を1か月単位の変形（V1 から V3）に変える。番号が違うので、W06 の P1 は入らない
    saveEmployee(dependencies, hr, { ...byId("E035"), workStyleId: "W07" });
    const [target] = shiftBulkPreviewOf(
      dependencies,
      hr,
      byId("E009"),
      "2027-01",
      { "2027-01-05": "P1" },
      ["E035"],
    );
    expect(target?.reason).toContain(
      `勤務形態が${byId("E009").name}さんと違う`,
    );
    expect(target?.changed).toBe(0);
  });

  it("AC-B40 在籍していない日と休業などの日には入れず、1人ずつの保存でも断る", () => {
    const { dependencies } = setup();
    const hr = byId("E002");
    saveEmployee(dependencies, hr, {
      ...byId("E034"),
      absencePeriods: [
        {
          kind: AbsenceKind.childcare,
          from: "2027-01-10",
          until: "2027-01-31",
        },
      ],
    });
    const [target] = shiftBulkPreviewOf(
      dependencies,
      hr,
      byId("E009"),
      "2027-01",
      { "2027-01-05": "P1", "2027-01-12": "P1" },
      ["E034"],
    );
    expect(target?.skipped).toEqual(["2027-01-12"]);
    expect(target?.patternIds).toEqual({ "2027-01-05": "P1" });
    expect(() =>
      saveShiftMonth(dependencies, hr, {
        employeeId: "E034",
        month: "2027-01",
        patternIds: { "2027-01-12": "P1" },
      }),
    ).toThrow(ShiftRuleError);
  });

  it("AC-B41 組む時点で、休息の不足と、深夜にかかる勤務が3日続いた日を注意にする", () => {
    const { dependencies } = setup();
    const warnings = shiftPlanWarningsOf(
      dependencies,
      byId("E009"),
      "2027-01",
      {
        "2027-01-05": "P3",
        "2027-01-06": "P3",
        "2027-01-07": "P3",
        "2027-01-08": "P1",
      },
    );
    expect(warnings.get("2027-01-06")).toBeUndefined();
    expect(warnings.get("2027-01-07")).toEqual(["連続の夜勤3日目"]);
    expect(warnings.get("2027-01-08")).toContain("休息の不足");
  });
});
