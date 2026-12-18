import { loadTestData, testDataMonthEnd } from "../demo/test-data";
import type { Employee } from "../domain/employee";
import type { Dependencies } from "./dependencies";
import { RetiredEmployeeError } from "./employment";
import { leaveSummaryOf } from "./leave";
import { noticesFor } from "./notices";
import { payrollRowsOf } from "./payroll";
import { recordPunch } from "./punch";
import { RequestRuleError, submitRequest, type SubmitInput } from "./requests";
import { createTestDependencies } from "./test-dependencies";

/** 試しのデータを読み込んだ状態。now は UTC */
async function setup(now: string) {
  const { dependencies, store, setNow } = createTestDependencies(now);
  // 2027年より後の時点を試す時も、2026年12月の日付のまま読み込む。D-014
  await loadTestData(
    store,
    new Date(now < testDataMonthEnd ? now : testDataMonthEnd),
  );
  return { dependencies, setNow };
}

const find = (dependencies: Dependencies, id: string) =>
  dependencies.repositories.employees.list().find((e) => e.id === id)!;

/** 従業員の項目を変える。試しのデータの架空の人だけに使う */
function change(
  dependencies: Dependencies,
  id: string,
  values: Partial<Employee>,
) {
  dependencies.repositories.employees.save({
    ...find(dependencies, id),
    ...values,
  });
}

const clockIn = {
  employeeId: "E010",
  kind: "clockIn",
  location: "office",
} as const;

describe("AC-H03 退職した人の打刻と申請", () => {
  it("L-30 AC-H03 退職日の翌日からは、理由の文つきで打刻を断り、何も残さない", async () => {
    // 日本時間の2026-12-21 9:00
    const { dependencies } = await setup("2026-12-21T00:00:00Z");
    change(dependencies, "E010", { retireDate: "2026-12-20" });

    expect(() => recordPunch(dependencies, clockIn)).toThrow(
      new RetiredEmployeeError("2026-12-20", "打刻"),
    );
    expect(() => recordPunch(dependencies, clockIn)).toThrow(
      "2026-12-20に退職しているため、打刻できません。",
    );
    expect(dependencies.repositories.punches.listByEmployee("E010")).toEqual(
      [],
    );
  });

  it("L-30 AC-H03 退職日の当日は打刻できる", async () => {
    const { dependencies } = await setup("2026-12-20T00:00:00Z");
    change(dependencies, "E010", { retireDate: "2026-12-20" });

    expect(recordPunch(dependencies, clockIn).employeeId).toBe("E010");
  });

  const overtime: SubmitInput = {
    applicantId: "E010",
    kind: "overtime",
    targetDate: "2026-12-18",
    reason: "月末の締め",
    correctedPunch: undefined,
    plannedMinutes: 60,
  };

  it("L-32 AC-H03 退職日の翌日からは、理由の文つきで申請を断り、何も残さない", async () => {
    const { dependencies } = await setup("2026-12-21T00:00:00Z");
    change(dependencies, "E010", { retireDate: "2026-12-20" });
    const before = dependencies.repositories.requests.list().length;

    expect(() => submitRequest(dependencies, overtime)).toThrow(
      "2026-12-20に退職しているため、申請できません。",
    );
    expect(dependencies.repositories.requests.list()).toHaveLength(before);
  });

  it("AC-H03 在籍の間も、退職日より後の日の申請は断る", async () => {
    const { dependencies } = await setup("2026-12-18T00:00:00Z");
    change(dependencies, "E010", { retireDate: "2026-12-20" });

    expect(() =>
      submitRequest(dependencies, { ...overtime, targetDate: "2026-12-21" }),
    ).toThrow(
      new RequestRuleError("退職日（2026-12-20）より後の日は申請できません。"),
    );
    expect(
      submitRequest(dependencies, { ...overtime, targetDate: "2026-12-20" })
        .status,
    ).toBe("pending");
  });
});

describe("L-11 L-12 AC-E01 AC-E04 退職した人の年次有給休暇", () => {
  it("L-11 AC-E01 退職日より後の基準日には付与しない", async () => {
    const { dependencies } = await setup("2026-12-20T00:00:00Z");
    change(dependencies, "E007", { retireDate: "2026-09-30" });
    expect(
      leaveSummaryOf(dependencies, find(dependencies, "E007")).grants,
    ).toEqual([]);

    change(dependencies, "E007", { retireDate: "2026-10-01" });
    expect(
      leaveSummaryOf(dependencies, find(dependencies, "E007")).grants,
    ).toEqual([{ grantDate: "2026-10-01", days: 10, expiresOn: "2028-10-01" }]);
  });

  it("L-12 AC-E04 退職日の翌日からは、年5日の知らせを出さない", async () => {
    const { dependencies } = await setup("2027-07-01T00:00:00Z");
    const aboutE007 = () =>
      noticesFor(dependencies, find(dependencies, "E002")).filter(
        (n) => n.employeeId === "E007",
      );

    change(dependencies, "E007", { retireDate: "2027-07-01" });
    expect(aboutE007()).toHaveLength(1);

    change(dependencies, "E007", { retireDate: "2027-06-30" });
    expect(aboutE007()).toEqual([]);
  });
});

describe("L-20 AC-G04 給与向けのCSVの行と在籍", () => {
  const idsOf = (dependencies: Dependencies, month: string) =>
    payrollRowsOf(dependencies, find(dependencies, "E002"), month).map(
      (row) => row.employeeId,
    );

  it("L-20 AC-G04 その月に1日でも在籍していれば行を出し、在籍していない月は出さない", async () => {
    const { dependencies } = await setup("2026-12-25T03:00:00Z");
    change(dependencies, "E007", { retireDate: "2026-11-30" });
    change(dependencies, "E011", { retireDate: "2026-12-01" });
    change(dependencies, "E009", { hireDate: "2027-01-01" });

    const december = idsOf(dependencies, "2026-12");
    expect(december).not.toContain("E007");
    expect(december).toContain("E011");
    expect(december).not.toContain("E009");
    expect(idsOf(dependencies, "2026-11")).toContain("E007");
    expect(idsOf(dependencies, "2027-01")).toContain("E009");
  });

  it("L-20 AC-G04 AC-G05 締め日が20日なら、その月の分の期間で在籍を見る", async () => {
    const { dependencies } = await setup("2026-12-25T03:00:00Z");
    const settings = dependencies.repositories.settings.get();
    dependencies.repositories.settings.save({ ...settings, closingDay: 20 });
    change(dependencies, "E007", { retireDate: "2026-11-25" });

    expect(idsOf(dependencies, "2026-12")).toContain("E007");
    expect(idsOf(dependencies, "2027-01")).not.toContain("E007");
  });
});
