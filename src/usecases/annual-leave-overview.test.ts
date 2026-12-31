import { loadTestData } from "../demo/test-data";
import { LeaveUnit } from "../domain/leave";
import { annualLeaveOverviewOf } from "./annual-leave-overview";
import { designateLeave, designationShortagesOf } from "./leave-designation";
import { submitRequest } from "./requests";
import { createTestDependencies } from "./test-dependencies";

/** 試しのデータを読み込んだ状態。業務日付は 2026-12-20 */
async function setup(now = "2026-12-20T00:00:00Z") {
  const { dependencies, store, setNow } = createTestDependencies(now);
  await loadTestData(store, new Date(now));
  const find = (id: string) =>
    dependencies.repositories.employees.list().find((e) => e.id === id)!;
  const rowOf = (id: string) =>
    annualLeaveOverviewOf(dependencies).rows.find((r) => r.employee.id === id)!;
  return { dependencies, setNow, find, rowOf };
}

describe("L-12 AC-E47 全員の年5日の取得と残り", () => {
  it("足りない人が先で、その中は期限の近い順。足りない人は、時季指定で足りない人と同じ", async () => {
    const { dependencies } = await setup();
    // E007 は1日取っている。残りの4日を申請中にして、足りている人にする
    for (const targetDate of [
      "2027-01-12",
      "2027-01-13",
      "2027-01-14",
      "2027-01-15",
    ])
      submitRequest(dependencies, {
        applicantId: "E007",
        kind: "leave",
        correctedPunch: undefined,
        targetDate,
        leave: { typeId: "annual", unit: LeaveUnit.full },
        reason: "家の用事",
      });
    const { rows } = annualLeaveOverviewOf(dependencies);
    const isShort = rows.map(({ progress }) => progress.shortage > 0);
    expect(isShort).toEqual(isShort.toSorted((a, b) => Number(b) - Number(a)));
    expect(rows.at(-1)?.employee.id).toBe("E007");
    const short = rows.filter(({ progress }) => progress.shortage > 0);
    const deadlines = short.map(({ progress }) => progress.deadline);
    expect(deadlines).toEqual(deadlines.toSorted());
    expect(new Set(deadlines).size).toBeGreaterThan(1);
    expect(short.map(({ employee }) => employee.id).toSorted()).toEqual(
      dependencies.repositories.employees
        .list()
        .filter((e) => designationShortagesOf(dependencies, e).length > 0)
        .map(({ id }) => id)
        .toSorted(),
    );
  });

  it("予定と申請中の日は、取った日に入れず、分けて返す（D-024）", async () => {
    const { dependencies, find, rowOf } = await setup();
    expect(rowOf("E007").progress).toMatchObject({
      takenDays: 1,
      plannedDays: 0,
      pendingDays: 0,
      shortage: 4,
      lastDay: "2027-09-30",
    });
    designateLeave(dependencies, find("E002"), {
      employeeId: "E007",
      date: "2027-02-02",
      heardOn: "2026-12-18",
      opinion: "差し支えない",
    });
    submitRequest(dependencies, {
      applicantId: "E007",
      kind: "leave",
      correctedPunch: undefined,
      targetDate: "2027-02-03",
      leave: { typeId: "annual", unit: LeaveUnit.full },
      reason: "家の用事",
    });
    expect(rowOf("E007").progress).toMatchObject({
      takenDays: 1,
      plannedDays: 1,
      pendingDays: 1,
      shortage: 2,
    });
  });

  it("前の付与の残りは、先に時効になる分として、使える最後の日と返す。合計の残りに入っている", async () => {
    const { rowOf } = await setup();
    const row = rowOf("E002");
    expect(row).toMatchObject({
      remaining: 40,
      expiring: { days: 20, lastDay: "2027-09-30" },
    });
    // 付与が1つだけの人には無い
    expect(rowOf("E007").expiring).toBeUndefined();
  });

  it("付与の無い人と、付与が10日未満の人は、対象でない人に分け、退職した人は出さない", async () => {
    const { dependencies, find } = await setup();
    dependencies.repositories.employees.save({
      ...find("E004"),
      hireDate: "2026-12-01",
    });
    dependencies.repositories.employees.save({
      ...find("E005"),
      retireDate: "2026-12-10",
    });
    const { rows, others } = annualLeaveOverviewOf(dependencies);
    expect(others.find((o) => o.employee.id === "E004")).toMatchObject({
      hasGrant: false,
      remaining: 0,
    });
    const listed = [...rows, ...others].map(({ employee }) => employee.id);
    expect(listed).not.toContain("E005");
    for (const { hasGrant, progress } of others) {
      expect(progress).toBeUndefined();
      expect(typeof hasGrant).toBe("boolean");
    }
    expect(others.some(({ hasGrant }) => hasGrant)).toBe(true);
  });
});
