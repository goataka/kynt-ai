import { loadTestData } from "../demo/test-data";
import { leaveLedgerOf, LeaveUnit } from "../domain/leave";
import type { Dependencies } from "./dependencies";
import { leaveSummaryOf } from "./leave";
import {
  designateLeave,
  designationShortagesOf,
  LeaveDesignationRuleError,
  upcomingDesignationsOf,
  withdrawDesignation,
  type DesignationInput,
} from "./leave-designation";
import { submitRequest } from "./requests";
import { createTestDependencies } from "./test-dependencies";

/** 試しのデータを読み込んだ状態。業務日付は 2026-12-20 */
async function setup(now = "2026-12-20T00:00:00Z") {
  const { dependencies, store, setNow } = createTestDependencies(now);
  await loadTestData(store, new Date(now));
  return { dependencies, setNow };
}

const find = (dependencies: Dependencies, id: string) =>
  dependencies.repositories.employees.list().find((e) => e.id === id)!;

const input = (date: string): DesignationInput => ({
  employeeId: "E007",
  date,
  heardOn: "2026-12-18",
  opinion: "2月の初めなら業務に差し支えないとのこと",
});

const shortageOfE007 = (dependencies: Dependencies) =>
  designationShortagesOf(dependencies, find(dependencies, "E007")).map(
    ({ grantDate, shortage }) => ({ grantDate, shortage }),
  );

describe("L-12 E-12 年次有給休暇の時季指定", () => {
  it("AC-E30 人事・労務が E007 の時季を指定すると、承認済みの休暇になり、年5日と管理簿に数える", async () => {
    const { dependencies } = await setup();
    expect(shortageOfE007(dependencies)).toEqual([
      { grantDate: "2026-10-01", shortage: 4 },
    ]);

    const request = designateLeave(
      dependencies,
      find(dependencies, "E002"),
      input("2027-02-02"),
    );

    expect(request).toMatchObject({
      applicantId: "E007",
      kind: "leave",
      targetDate: "2027-02-02",
      status: "approved",
      deciderId: "E002",
      designation: {
        designatedById: "E002",
        heardOn: "2026-12-18",
        opinion: "2月の初めなら業務に差し支えないとのこと",
      },
    });
    const summary = leaveSummaryOf(dependencies, find(dependencies, "E007"));
    // 指定した日は先の日付のため、取った日ではなく予定に数える（D-024）
    expect(summary.fiveDays[0]?.takenDays).toBe(1);
    expect(summary.fiveDays[0]?.plannedDays).toBe(1);
    expect(summary.taken).toContainEqual({
      date: "2027-02-02",
      typeId: "annual",
      unit: LeaveUnit.full,
      designated: true,
    });
    expect(shortageOfE007(dependencies)).toEqual([
      { grantDate: "2026-10-01", shortage: 3 },
    ]);
    expect(dependencies.repositories.auditLogs.list().at(-1)).toMatchObject({
      actorId: "E002",
      action: "leave.designate",
      targetId: request.id,
      after: expect.stringContaining(
        "2026-12-18に聞いた本人の意見：2月の初めなら",
      ),
    });
  });

  it("AC-E30 指定した日が来ると、取った日に数え、管理簿の時季に時季指定として載る", async () => {
    const { dependencies, setNow } = await setup();
    designateLeave(
      dependencies,
      find(dependencies, "E002"),
      input("2027-02-02"),
    );
    setNow("2027-02-03T00:00:00Z");
    const summary = leaveSummaryOf(dependencies, find(dependencies, "E007"));
    expect(summary.fiveDays[0]?.takenDays).toBe(2);
    const ledger = leaveLedgerOf(summary.grants, summary.taken, "2027-02-03");
    expect(
      ledger.find((row) => row.grant.grantDate === "2026-10-01")?.taken,
    ).toContainEqual(
      expect.objectContaining({ date: "2027-02-02", designated: true }),
    );
  });

  it("AC-E31 本人が取った日、承認済みの予定の日、申請中の日は5日から引き、5日に届くと指定できない", async () => {
    const { dependencies } = await setup();
    submitRequest(dependencies, {
      applicantId: "E007",
      kind: "leave",
      targetDate: "2027-03-02",
      reason: "私用",
      correctedPunch: undefined,
      leave: { typeId: "annual", unit: LeaveUnit.full },
    });
    expect(shortageOfE007(dependencies)).toEqual([
      { grantDate: "2026-10-01", shortage: 3 },
    ]);

    const hr = find(dependencies, "E002");
    ["2027-02-02", "2027-02-03", "2027-02-04"].forEach((date) =>
      designateLeave(dependencies, hr, input(date)),
    );

    expect(shortageOfE007(dependencies)).toEqual([]);
    expect(() => designateLeave(dependencies, hr, input("2027-02-05"))).toThrow(
      "時季指定で取らせる日がありません",
    );
  });

  it("AC-E31 足りないのが半日の人には、全日で指定しない", async () => {
    const { dependencies } = await setup();
    submitRequest(dependencies, {
      applicantId: "E007",
      kind: "leave",
      targetDate: "2027-03-02",
      reason: "私用",
      correctedPunch: undefined,
      leave: { typeId: "annual", unit: LeaveUnit.morning },
    });
    const hr = find(dependencies, "E002");
    ["2027-02-02", "2027-02-03", "2027-02-04"].forEach((date) =>
      designateLeave(dependencies, hr, input(date)),
    );
    expect(shortageOfE007(dependencies)).toEqual([
      { grantDate: "2026-10-01", shortage: 0.5 },
    ]);

    expect(() => designateLeave(dependencies, hr, input("2027-02-05"))).toThrow(
      "1日に満たないため全日では指定できません",
    );
    expect(shortageOfE007(dependencies)).toEqual([
      { grantDate: "2026-10-01", shortage: 0.5 },
    ]);
  });

  it.each([
    ["人事・労務でない人", "E003", input("2027-02-02"), "人事・労務です"],
    ["今日の日", "E002", input("2026-12-20"), "明日より後の日"],
    [
      "まだ来ていない意見を聞いた日",
      "E002",
      { ...input("2027-02-02"), heardOn: "2026-12-21" },
      "意見を聞いた日",
    ],
    [
      "空の意見",
      "E002",
      { ...input("2027-02-02"), opinion: "  " },
      "施行規則第24条の6",
    ],
    [
      "休日",
      "E002",
      input("2027-02-07"),
      "休日か、シフトの割り当ての無い日です",
    ],
    ["期限の後の日", "E002", input("2027-10-01"), "取らせる日がありません"],
  ])("AC-E30 %s は指定できない", async (_, actorId, given, message) => {
    const { dependencies } = await setup();
    expect(() =>
      designateLeave(dependencies, find(dependencies, actorId), given),
    ).toThrow(message);
    expect(shortageOfE007(dependencies)).toEqual([
      { grantDate: "2026-10-01", shortage: 4 },
    ]);
  });

  it("AC-E30 休暇の申請がある日は指定できない", async () => {
    const { dependencies } = await setup();
    submitRequest(dependencies, {
      applicantId: "E007",
      kind: "leave",
      targetDate: "2027-02-02",
      reason: "私用",
      correctedPunch: undefined,
      leave: { typeId: "annual", unit: LeaveUnit.full },
    });
    expect(() =>
      designateLeave(
        dependencies,
        find(dependencies, "E002"),
        input("2027-02-02"),
      ),
    ).toThrow(LeaveDesignationRuleError);
  });

  it("AC-E32 まだ来ていない時季指定は、理由を書いて取り消せる。足りない日数は戻る", async () => {
    const { dependencies } = await setup();
    const hr = find(dependencies, "E002");
    const request = designateLeave(dependencies, hr, input("2027-02-02"));
    expect(upcomingDesignationsOf(dependencies).map((r) => r.id)).toEqual([
      request.id,
    ]);

    expect(() => withdrawDesignation(dependencies, hr, request.id, "")).toThrow(
      "理由",
    );
    withdrawDesignation(
      dependencies,
      hr,
      request.id,
      "本人と話し、3月に変える",
    );

    expect(shortageOfE007(dependencies)).toEqual([
      { grantDate: "2026-10-01", shortage: 4 },
    ]);
    expect(upcomingDesignationsOf(dependencies)).toEqual([]);
    expect(dependencies.repositories.auditLogs.list().at(-1)).toMatchObject({
      action: "leave.withdrawDesignation",
      reason: "本人と話し、3月に変える",
    });
  });

  it("AC-E32 その日が来た時季指定は取り消せない", async () => {
    const { dependencies, setNow } = await setup();
    const hr = find(dependencies, "E002");
    const request = designateLeave(dependencies, hr, input("2027-02-02"));
    setNow("2027-02-02T00:00:00Z");
    expect(() =>
      withdrawDesignation(dependencies, hr, request.id, "変える"),
    ).toThrow("取り消せません");
  });
});
