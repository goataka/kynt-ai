import { loadTestData } from "../demo/test-data";
import { AbsenceKind } from "../domain/absence";
import { CloseAction, CloseStage } from "../domain/monthly-close";
import type { Employee } from "../domain/employee";
import type { Dependencies } from "./dependencies";
import { saveEmployee } from "./employees";
import { changeCloseStage } from "./monthly-close";
import { premiumWageRowsOf, recordHourlyWage } from "./premium-wage";
import { createTestDependencies } from "./test-dependencies";

/** 試しのデータでは、E004 の 2026-11 分が締めてあり、締め日は月末 */
async function setup() {
  const now = "2026-12-20T00:00:00Z";
  const { dependencies, store } = createTestDependencies(now);
  await loadTestData(store, new Date(now));
  return dependencies;
}

const find = (dependencies: Dependencies, id: string) =>
  dependencies.repositories.employees.list().find((e) => e.id === id)!;

const save = (dependencies: Dependencies, change: Partial<Employee>) =>
  saveEmployee(dependencies, find(dependencies, "E002"), {
    ...find(dependencies, "E004"),
    ...change,
  });

describe("L-20 締めた月の計算を変える従業員の情報の変更を断る（D-059）", () => {
  it("AC-G18 入社日を締めた月の中の日に変えると断る", async () => {
    const dependencies = await setup();
    expect(() => save(dependencies, { hireDate: "2026-11-15" })).toThrow(
      "締めた月（2026-11分）",
    );
  });

  it("AC-G18 D-064 入社日を締めた月の初日に変えても、年休の付与日が変わるので断る", async () => {
    const dependencies = await setup();
    expect(() => save(dependencies, { hireDate: "2026-11-01" })).toThrow(
      "締めた月（2026-11分）",
    );
    expect(() => save(dependencies, { hireDate: "2023-04-01" })).toThrow(
      "締めた月（2026-11分）",
    );
  });

  it("AC-G18 D-064 解除の要る締めた月が2つ以上なら、すべての月を示す", async () => {
    const dependencies = await setup();
    dependencies.repositories.monthlyCloses.save({
      id: "E004-2026-10",
      employeeId: "E004",
      month: "2026-10",
      stage: CloseStage.closed,
      updatedAt: "2026-11-03T01:00:00.000Z",
      updatedBy: "E002",
    });
    expect(() => save(dependencies, { hireDate: "2026-10-01" })).toThrow(
      "締めた月（2026-10分、2026-11分）の計算を変えるので、できません。締めていない月に及ぶ日にするか、先に締めと出力のタブで、これらの月の締めを解除してください。",
    );
  });

  it("AC-G18 退職日を締めた月の中の日にすると断り、締めた月より後の日なら受け付ける", async () => {
    const dependencies = await setup();
    expect(() => save(dependencies, { retireDate: "2026-11-20" })).toThrow(
      "この退職日の変更は、締めた月（2026-11分）",
    );
    save(dependencies, { retireDate: "2027-03-31" });
    expect(find(dependencies, "E004").retireDate).toBe("2027-03-31");
  });

  it("AC-G18 休業の期間を締めた月に足すと断り、締めていない月なら受け付ける", async () => {
    const dependencies = await setup();
    expect(() =>
      save(dependencies, {
        absencePeriods: [
          { kind: AbsenceKind.leaveOfAbsence, from: "2026-11-25" },
        ],
      }),
    ).toThrow("この休業や休職の期間の変更は、締めた月（2026-11分）");
    save(dependencies, {
      absencePeriods: [
        { kind: AbsenceKind.leaveOfAbsence, from: "2026-12-25" },
      ],
    });
    expect(find(dependencies, "E004").absencePeriods).toHaveLength(1);
  });

  it("AC-G18 ほかの会社の時間の申告は、締めた月の分でも受け付ける（見張りの知らせにだけ使う）", async () => {
    const dependencies = await setup();
    save(dependencies, {
      otherEmployerHours: [{ month: "2026-11", minutes: 600 }],
    });
    expect(find(dependencies, "E004").otherEmployerHours).toHaveLength(1);
  });
});

describe("C-06 締めた月の割増の分は、締めた時の賃金で出す（D-059）", () => {
  it("AC-G18 締めた後に賃金を変えても、締めた月の割増の分は変わらない", async () => {
    const dependencies = await setup();
    const hr = find(dependencies, "E002");
    recordHourlyWage(dependencies, hr, "E004", 1000);
    const { monthlyCloses } = dependencies.repositories;
    const december = monthlyCloses
      .list()
      .find((c) => c.employeeId === "E004" && c.month === "2026-12");
    monthlyCloses.save({
      id: "E004-2026-12",
      employeeId: "E004",
      month: "2026-12",
      updatedAt: "2026-12-20T00:00:00.000Z",
      updatedBy: "E002",
      ...december,
      stage: CloseStage.approved,
    });
    changeCloseStage(dependencies, hr, {
      action: CloseAction.close,
      employeeId: "E004",
      month: "2026-12",
      warningsAccepted: true,
      // 試しのデータの12月には要確認の日が残るので、締めに理由が要る（AC-G19）
      reason: "要確認の日は別に確かめた",
    });
    recordHourlyWage(dependencies, hr, "E004", 2000);
    const wageOf = (month: string) =>
      premiumWageRowsOf(dependencies, hr, month).find(
        (row) => row.employeeId === "E004",
      )?.hourlyWage;
    expect(wageOf("2026-12")).toBe(1000);
    // 締めていない月は今の賃金で出す
    expect(wageOf("2027-01")).toBe(2000);
  });

  it("AC-G18 締めた時に賃金が無かった月は、ブラウザの保存（JSON）を通した後に賃金を入れても、割増の分を出さない", async () => {
    const dependencies = await setup();
    const hr = find(dependencies, "E002");
    const { monthlyCloses } = dependencies.repositories;
    const december = monthlyCloses
      .list()
      .find((c) => c.employeeId === "E004" && c.month === "2026-12");
    monthlyCloses.save({
      id: "E004-2026-12",
      employeeId: "E004",
      month: "2026-12",
      updatedAt: "2026-12-20T00:00:00.000Z",
      updatedBy: "E002",
      ...december,
      stage: CloseStage.approved,
    });
    changeCloseStage(dependencies, hr, {
      action: CloseAction.close,
      employeeId: "E004",
      month: "2026-12",
      warningsAccepted: true,
      // 試しのデータの12月には要確認の日が残るので、締めに理由が要る（AC-G19）
      reason: "要確認の日は別に確かめた",
    });
    // ブラウザの保存は JSON なので、undefined の項目は消える。JSON を通して読み直す
    monthlyCloses
      .list()
      .forEach((close) =>
        monthlyCloses.save(JSON.parse(JSON.stringify(close)) as typeof close),
      );
    recordHourlyWage(dependencies, hr, "E004", 2000);
    const row = premiumWageRowsOf(dependencies, hr, "2026-12").find(
      (r) => r.employeeId === "E004",
    );
    expect(row?.hourlyWage).toBeUndefined();
    expect(row?.amounts).toBeUndefined();
  });
});
