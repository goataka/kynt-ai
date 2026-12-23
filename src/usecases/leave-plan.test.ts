import { loadTestData } from "../demo/test-data";
import type { Dependencies } from "./dependencies";
import { designateLeave, withdrawDesignation } from "./leave-designation";
import { leaveWorkdayOf } from "./timesheet";
import { planLeave, plannableDaysOf } from "./leave-plan";
import { leaveSummaryOf } from "./leave";
import { createTestDependencies } from "./test-dependencies";

async function setup(now = "2026-12-14T00:00:00Z") {
  const { dependencies, store, setNow } = createTestDependencies(now);
  await loadTestData(store, new Date(now));
  return { dependencies, setNow };
}
const find = (dependencies: Dependencies, id: string) =>
  dependencies.repositories.employees.list().find((e) => e.id === id)!;

const agreement = "2026年度 計画年休の協定（2026-04-01締結）";

describe("年休を取らせてよい日 D-044", () => {
  it("AC-E40 AC-E30 シフトの人は割り当てのある日だけで、会社の休日でも割り当てがあれば入れられる", async () => {
    const { dependencies } = await setup();
    const e002 = find(dependencies, "E002");
    // E009 はシフト。2026-12-20（日曜）は割り当てがあり、2026-12-18（金曜）は割り当てが無い
    expect(
      planLeave(dependencies, e002, {
        employeeIds: ["E009"],
        date: "2026-12-20",
        agreement,
      }),
    ).toHaveLength(1);
    expect(() =>
      planLeave(dependencies, e002, {
        employeeIds: ["E009"],
        date: "2026-12-18",
        agreement,
      }),
    ).toThrow("シフトの割り当ての無い日");
    expect(() =>
      designateLeave(dependencies, e002, {
        employeeId: "E009",
        date: "2026-12-18",
        heardOn: "2026-12-14",
        opinion: "どの日でもよい",
      }),
    ).toThrow("シフトの割り当ての無い日");
  });
});

describe("年休を取らせてよい日 週の日数の少ない人 D-044", () => {
  it("AC-E40 働く曜日を持たないので、その人の暦の勤務日なら入れられ、休日は断る", async () => {
    const { dependencies } = await setup();
    const { employees, workStyles } = dependencies.repositories;
    const w01 = workStyles.list().find(({ id }) => id === "W01")!;
    workStyles.save({ ...w01, id: "W99", name: "週3日", weeklyWorkDays: 3 });
    const e004 = { ...find(dependencies, "E004"), workStyleId: "W99" };
    employees.save(e004);
    // 2026-12-18 は金曜、2026-12-20 は日曜
    expect(leaveWorkdayOf(dependencies, e004, "2026-12-18")).toBe(true);
    expect(leaveWorkdayOf(dependencies, e004, "2026-12-20")).toBe(false);
  });
});

describe("年次有給休暇の計画的付与 要件 E-15", () => {
  it("AC-E40 L-66 人事・労務が選んだ人の日を計画的付与の年休にすると、承認済みの休暇になり、監査ログに1人ずつ残る", async () => {
    const { dependencies } = await setup();
    const e002 = find(dependencies, "E002");

    const made = planLeave(dependencies, e002, {
      employeeIds: ["E004", "E009", "E004"],
      date: "2026-12-22",
      agreement,
    });

    expect(made).toHaveLength(2);
    expect(made[0]).toMatchObject({
      applicantId: "E004",
      status: "approved",
      plan: { plannedById: "E002", agreement },
      leave: { typeId: "annual", unit: "full" },
    });
    expect(
      dependencies.repositories.auditLogs
        .list()
        .filter((log) => log.action === "leave.plan")
        .map((log) => log.detail),
    ).toEqual(["E004 2026-12-22", "E009 2026-12-22"]);
    expect(
      leaveSummaryOf(
        dependencies,
        find(dependencies, "E004"),
        "2026-12-23",
      ).taken.find((t) => t.date === "2026-12-22"),
    ).toMatchObject({ planned: true });
  });

  it("AC-E40 L-66 本人が自由に使う5日を残し、それを超える日は入れず、1人でも入れられなければ誰にも入れない", async () => {
    const { dependencies } = await setup();
    const e002 = find(dependencies, "E002");
    // E007 は付与の日に10日を持つので、計画的付与は5日まで
    for (const date of [
      "2026-12-15",
      "2026-12-16",
      "2026-12-21",
      "2026-12-22",
      "2026-12-23",
    ]) {
      planLeave(dependencies, e002, { employeeIds: ["E007"], date, agreement });
    }
    const before = dependencies.repositories.requests.list().length;

    expect(() =>
      planLeave(dependencies, e002, {
        employeeIds: ["E004", "E007"],
        date: "2026-12-24",
        agreement,
      }),
    ).toThrow(/E007：計画的付与で取らせられる日がありません。.*第39条第6項/);
    expect(dependencies.repositories.requests.list()).toHaveLength(before);
  });

  it.each([
    ["E004", "2026-12-22", agreement, "人事・労務です"],
    ["E002", "2026-12-22", " ", "労使協定"],
    ["E002", "2026-12-14", agreement, "明日より後"],
    ["E002", "2026-12-26", agreement, "休日か、シフトの割り当ての無い日です"],
  ])(
    "AC-E40 %s が %s に協定「%s」で入れようとすると断る",
    async (actorId, date, text, message) => {
      const { dependencies } = await setup();
      expect(() =>
        planLeave(dependencies, find(dependencies, actorId), {
          employeeIds: ["E009"],
          date,
          agreement: text,
        }),
      ).toThrow(message);
    },
  );

  it("AC-E40 まだ来ていない計画的付与は、理由を書いて取り消せ、監査ログに残る", async () => {
    const { dependencies } = await setup();
    const e002 = find(dependencies, "E002");
    const [made] = planLeave(dependencies, e002, {
      employeeIds: ["E009"],
      date: "2026-12-22",
      agreement,
    });

    withdrawDesignation(
      dependencies,
      e002,
      made!.id,
      "店舗の繁忙のため日を変える",
    );

    expect(
      dependencies.repositories.requests.list().find((r) => r.id === made!.id)
        ?.status,
    ).toBe("withdrawn");
    expect(dependencies.repositories.auditLogs.list().at(-1)).toMatchObject({
      action: "leave.withdrawPlan",
      reason: "店舗の繁忙のため日を変える",
    });
    expect(
      plannableDaysOf(dependencies, find(dependencies, "E009"), "2026-12-22")
        ?.planned,
    ).toBe(0);
  });
});
