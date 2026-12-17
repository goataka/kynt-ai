import { loadTestData } from "../demo/test-data";
import type { Employee } from "../domain/employee";
import type { Dependencies } from "./dependencies";
import {
  canSeeStatusSummary,
  statusSummaryOf,
  statusTargetsOf,
} from "./status-summary";
import { createTestDependencies } from "./test-dependencies";

/** 試しのデータを読み込んだ状態。now は UTC */
async function setup(now = "2026-12-25T03:00:00Z") {
  const { dependencies, store } = createTestDependencies(now);
  await loadTestData(store, new Date(now));
  return { dependencies };
}

const find = (dependencies: Dependencies, id: string) =>
  dependencies.repositories.employees.list().find((e) => e.id === id)!;
const idsOf = (people: readonly { employeeId: string }[]) =>
  people.map((p) => p.employeeId);
const targetIds = (dependencies: Dependencies, viewerId: string) =>
  statusTargetsOf(dependencies, find(dependencies, viewerId), "2026-12").map(
    (e) => e.id,
  );

describe("L-04 L-12 L-32 AC-M01 人事と経営者は全員の状況を見る", () => {
  it("L-32 AC-M01 承認待ち、打刻漏れ、36協定の予告の件数と、当てはまる人が出る", async () => {
    const { dependencies } = await setup();
    const summary = statusSummaryOf(
      dependencies,
      find(dependencies, "E002"),
      "2026-12",
    );
    const item = (kind: string) => summary.items.find((i) => i.kind === kind)!;

    expect(item("pendingRequests").count).toBe(4);
    expect(idsOf(item("pendingRequests").people)).toEqual([
      "E004",
      "E022",
      "E025",
      "E030",
    ]);
    expect(idsOf(item("missingClockOut").people)).toEqual(["E004", "E030"]);
    expect(idsOf(item("overtimeWarning").people)).toEqual(["E011"]);
    expect(item("overtimeExceeded").count).toBe(0);
  });

  it("AC-M01 人事・労務と経営者は全員が対象になる", async () => {
    const { dependencies } = await setup();
    expect(targetIds(dependencies, "E002")).toHaveLength(31);
    expect(targetIds(dependencies, "E001")).toHaveLength(31);
  });

  it("AC-M01 締めの段階ごとに、その月の人を分ける", async () => {
    const { dependencies } = await setup();
    const { stages } = statusSummaryOf(
      dependencies,
      find(dependencies, "E002"),
      "2026-11",
    );
    const stage = (key: string) =>
      idsOf(stages.find((s) => s.stage === key)!.people);
    expect(stage("confirmed")).toEqual(["E005"]);
    expect(stage("closed")).toEqual(["E004"]);
    expect(stage("open")).toHaveLength(29);
  });

  it("AC-M01 その月の締めの期間に在籍していない人は出さない", async () => {
    const { dependencies } = await setup();
    const e007: Employee = {
      ...find(dependencies, "E007"),
      retireDate: "2026-11-30",
    };
    dependencies.repositories.employees.save(e007);
    expect(targetIds(dependencies, "E002")).not.toContain("E007");
    expect(
      statusTargetsOf(dependencies, find(dependencies, "E002"), "2026-11").map(
        (e) => e.id,
      ),
    ).toContain("E007");
  });
});

describe("J-02 AC-M02 上長は自分が承認する部下の分だけ見る", () => {
  it("J-02 AC-M02 E008 には部下の E009 と E011 だけが出る", async () => {
    const { dependencies } = await setup();
    expect(targetIds(dependencies, "E008")).toEqual(["E009", "E011"]);
    const { items } = statusSummaryOf(
      dependencies,
      find(dependencies, "E008"),
      "2026-12",
    );
    expect(items.find((i) => i.kind === "pendingRequests")!.count).toBe(0);
  });

  it("J-02 AC-M02 代理承認者の E003 には、自分の部下と、代わりに承認する E009 と E011 が出て、自分は出ない", async () => {
    const { dependencies } = await setup();
    expect(targetIds(dependencies, "E003")).toEqual([
      "E004",
      "E005",
      "E006",
      "E007",
      "E009",
      "E011",
      "E038",
      "E039",
      "E040",
    ]);
  });

  it("J-02 AC-M02 承認する部下がいない従業員と監査は開けない", async () => {
    const { dependencies } = await setup();
    const employees = dependencies.repositories.employees.list();
    const can = (id: string) =>
      canSeeStatusSummary(find(dependencies, id), employees, "2026-12-25");
    expect(can("E004")).toBe(false);
    expect(can("E010")).toBe(false);
    expect(can("E003")).toBe(true);
    expect(can("E002")).toBe(true);
    expect(can("E001")).toBe(true);
  });
});

describe("AC-M03 所属ごとの時間", () => {
  it("AC-M03 店舗の2人の実労働と法定外の合計と、1人あたりが出る", async () => {
    const { dependencies } = await setup();
    const { departments } = statusSummaryOf(
      dependencies,
      find(dependencies, "E008"),
      "2026-12",
    );
    expect(departments).toEqual([
      {
        department: "店舗",
        people: 2,
        workingMinutes: 13470,
        legalOvertimeMinutes: 2670,
        averageWorkingMinutes: 6735,
        averageLegalOvertimeMinutes: 1335,
      },
    ]);
  });
});

describe("L-41 AC-F07 AC-M01 月80時間超は、状況の一覧でも人事・労務にだけ出す", () => {
  /** E011（上長は E008）の10月に、週40時間を超えた時間が約90時間になる合計を入れる。31日の枠は177時間8分 */
  async function withLongMonth() {
    const { dependencies } = await setup();
    dependencies.repositories.monthlyRecords.save({
      id: "E011-2026-10",
      employeeId: "E011",
      month: "2026-10",
      legalOvertimeMinutes: 80 * 60,
      legalHolidayMinutes: 0,
      workingMinutes: (177 + 90) * 60,
    });
    return dependencies;
  }
  const healthItem = (dependencies: Dependencies, viewerId: string) =>
    statusSummaryOf(
      dependencies,
      find(dependencies, viewerId),
      "2026-10",
    ).items.find((i) => i.kind === "healthOver80");

  it("L-41 AC-F07 AC-M01 人事・労務には、月80時間超の件数と当てはまる人が出る", async () => {
    const dependencies = await withLongMonth();
    const item = healthItem(dependencies, "E002");
    // 試しのデータの E003（管理監督者）も、10月は90時間を超える
    expect(item?.count).toBe(2);
    expect(idsOf(item?.people ?? [])).toEqual(["E003", "E011"]);
  });

  it("L-41 AC-F07 AC-M02 上長、代理承認者、経営者とシステム管理者には、月80時間超の項目そのものを出さない", async () => {
    const dependencies = await withLongMonth();
    // E008 は E011 の上長、E003 は代理承認者、E001 は経営者とシステム管理者
    expect(targetIds(dependencies, "E008")).toContain("E011");
    for (const viewerId of ["E008", "E003", "E001"]) {
      expect(healthItem(dependencies, viewerId)).toBeUndefined();
    }
    // ほかの項目は今までどおり出る
    expect(
      statusSummaryOf(
        dependencies,
        find(dependencies, "E008"),
        "2026-10",
      ).items.map((i) => i.kind),
    ).toEqual([
      "pendingRequests",
      "pendingCloses",
      "missingClockOut",
      "overtimeWarning",
      "overtimeExceeded",
      "fiveDaysShort",
    ]);
  });
});
