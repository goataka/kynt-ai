import { loadTestData } from "../demo/test-data";
import type { Employee } from "../domain/employee";
import { employeePlansOf } from "./employee-plans";
import { createTestDependencies } from "./test-dependencies";

/** 業務日付は 2026-12-20。E006 は、契約も異動も無い人 */
async function setup() {
  const now = "2026-12-20T00:00:00Z";
  const { dependencies, store } = createTestDependencies(now);
  await loadTestData(store, new Date(now));
  const base = dependencies.repositories.employees
    .list()
    .find(({ id }) => id === "E006")!;
  return (change: Partial<Employee> = {}) =>
    employeePlansOf(dependencies, { ...base, ...change });
}
const contract = (until: string) => ({
  fixedTermContract: { since: "2026-02-01", until, renewals: 0 },
});

describe("AC-H22 従業員の予定と期限", () => {
  it("これからの異動、勤務形態、休業、18歳、退職、入社を、日の早い順に出す", async () => {
    const plans = await setup();
    expect(plans()).toEqual([]);
    expect(
      plans({
        transfer: {
          effectiveDate: "2027-04-01",
          department: "営業",
          managerId: undefined,
        },
        workStyleChanges: [
          { from: "2026-04-01", workStyleId: "W01" },
          { from: "2027-02-01", workStyleId: "W01" },
        ],
        absencePeriods: [
          { kind: "childcare", from: "2026-12-01", until: "2027-03-31" },
          { kind: "leaveOfAbsence", from: "2027-05-01" },
          { kind: "other", from: "2026-01-01", until: "2026-12-19" },
        ],
        adultDate: "2027-01-10",
        retireDate: "2027-06-30",
      }).map(({ text }) => text),
    ).toEqual([
      "2027-01-10に18歳",
      "2027-02-01から固定時間",
      "育児休業中（2027-03-31まで）",
      "2027-04-01から営業へ異動",
      "2027-05-01から休職",
      "2027-06-30に退職",
    ]);
    expect(plans({ hireDate: "2027-01-04" })).toMatchObject([
      { text: "2027-01-04に入社" },
    ]);
  });

  it("契約の満了は、知らせの出る60日前からと、過ぎたまま直していない時に、することとして先に並べる", async () => {
    const plans = await setup();
    expect(plans(contract("2027-02-19"))).toMatchObject([
      { text: "契約は2027-02-19まで", needsAction: false },
    ]);
    expect(
      plans({ ...contract("2027-02-18"), adultDate: "2026-12-25" }),
    ).toMatchObject([
      { text: "契約は2027-02-18まで", needsAction: true },
      { text: "2026-12-25に18歳" },
    ]);
    expect(plans(contract("2026-12-19"))).toMatchObject([
      { text: "契約が2026-12-19に満了", needsAction: true },
    ]);
  });

  it("パスワードの無い人は、することとして出す。退職した人には何も出さない", async () => {
    const plans = await setup();
    expect(plans({ id: "E099" })).toEqual([
      { text: "パスワードが未発行", needsAction: true },
    ]);
    expect(
      plans({
        id: "E099",
        ...contract("2026-12-19"),
        retireDate: "2026-12-19",
      }),
    ).toEqual([]);
    // 退職の当日までは在籍している
    expect(plans({ retireDate: "2026-12-20" })).toHaveLength(1);
  });
});
