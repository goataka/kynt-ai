import { loadTestData } from "../demo/test-data";
import { absenceProblemOf } from "../domain/absence";
import type { Employee } from "../domain/employee";
import type { Dependencies } from "./dependencies";
import { saveEmployee } from "./employees";
import { recordPunch } from "./punch";
import { submitRequest } from "./requests";
import { statusSummaryOf } from "./status-summary";
import { createTestDependencies } from "./test-dependencies";
import { attentionByDateOf } from "./timesheet";

/** 試しのデータ。日本時間の2026-12-22 12:00 */
async function setup() {
  const now = "2026-12-22T03:00:00Z";
  const { dependencies, store } = createTestDependencies(now);
  await loadTestData(store, new Date(now));
  return dependencies;
}

const find = (dependencies: Dependencies, id: string) =>
  dependencies.repositories.employees.list().find((e) => e.id === id)!;

/** E001 は、受け入れ基準の場面の日のほかの出勤日が記録なしになる */
function withAbsence(dependencies: Dependencies, change: Partial<Employee>) {
  saveEmployee(dependencies, find(dependencies, "E002"), {
    ...find(dependencies, "E001"),
    ...change,
  });
}

const unrecordedDays = (dependencies: Dependencies) =>
  [...attentionByDateOf(dependencies, find(dependencies, "E001"), "2026-12")]
    .filter(([, flags]) => flags.includes("記録なし"))
    .map(([date]) => date);

describe("E-09 休業と休職の期間", () => {
  it("L-11 AC-E24 人事が育児休業の期間を登録すると、その期間の出勤日は記録なしにならず、状況の一覧の記録なしからも外れ、監査ログに残る", async () => {
    const dependencies = await setup();
    expect(unrecordedDays(dependencies)).toContain("2026-12-14");

    withAbsence(dependencies, {
      absencePeriods: [{ kind: "childcare", from: "2026-12-01" }],
    });

    expect(unrecordedDays(dependencies)).toEqual([]);
    const unrecorded = statusSummaryOf(
      dependencies,
      find(dependencies, "E002"),
      "2026-12",
    ).items.find(({ kind }) => kind === "unrecorded")!;
    expect(unrecorded.people.map(({ employeeId }) => employeeId)).not.toContain(
      "E001",
    );
    const log = dependencies.repositories.auditLogs
      .list()
      .filter(({ targetId }) => targetId === "E001")
      .at(-1)!;
    expect(log.after).toContain("休業と休職 育児休業 2026-12-01から");
  });

  it("AC-E24 期間の外の日は、今までどおり記録なしになる", async () => {
    const dependencies = await setup();

    withAbsence(dependencies, {
      absencePeriods: [
        { kind: "leaveOfAbsence", from: "2026-12-01", until: "2026-12-10" },
      ],
    });

    const days = unrecordedDays(dependencies);
    expect(days.every((date) => date > "2026-12-10")).toBe(true);
    expect(days).toContain("2026-12-14");
  });

  it("AC-E25 休業の期間の日は打刻できず、理由と直し方が出る", async () => {
    const dependencies = await setup();
    withAbsence(dependencies, {
      absencePeriods: [{ kind: "familyCare", from: "2026-12-22" }],
    });

    expect(() =>
      recordPunch(dependencies, {
        employeeId: "E001",
        kind: "clockIn",
        location: "office",
      }),
    ).toThrow(
      "今日は介護休業 2026-12-22からの期間なので、打刻できません。休業や休職を早く終えて働く時は、人事・労務に期間の終わりの日を直してもらってください。",
    );
  });

  it("AC-E24 始まりの日が無い、終わりが始まりより前、期間が重なる時は、理由を出して登録しない", async () => {
    expect(absenceProblemOf([{ kind: "childcare", from: "" }])).toContain(
      "始まりの日",
    );
    expect(
      absenceProblemOf([
        { kind: "childcare", from: "2027-02-01", until: "2027-01-31" },
      ]),
    ).toContain("始まりの日（2027-02-01）より後");
    expect(
      absenceProblemOf([
        { kind: "childcare", from: "2027-01-01", until: "2027-03-31" },
        { kind: "leaveOfAbsence", from: "2027-03-31" },
      ]),
    ).toContain("重なっています");
    expect(
      absenceProblemOf([
        { kind: "childcare", from: "2027-01-01", until: "2027-03-31" },
        { kind: "leaveOfAbsence", from: "2027-04-01" },
      ]),
    ).toBeUndefined();

    const dependencies = await setup();
    expect(() =>
      withAbsence(dependencies, {
        absencePeriods: [{ kind: "childcare", from: "" }],
      }),
    ).toThrow("休業や休職の始まりの日を年-月-日で入れてください。");
  });
});

describe("E-09 休業の期間の休暇の申請", () => {
  it("L-11 AC-E37 育児休業の期間の日に、年次有給休暇は申請できず、理由が出る。期間の外の日は今までどおり申請できる", async () => {
    const dependencies = await setup();
    withAbsence(dependencies, {
      absencePeriods: [
        { kind: "childcare", from: "2027-01-04", until: "2027-01-31" },
      ],
    });
    const request = (targetDate: string) =>
      submitRequest(dependencies, {
        applicantId: "E001",
        kind: "leave",
        targetDate,
        reason: "私用",
        correctedPunch: undefined,
        leave: { typeId: "annual", unit: "full" },
      });

    expect(() => request("2027-01-05")).toThrow(
      "2027-01-05 は育児休業 2027-01-04から2027-01-31の期間なので、年次有給休暇は申請できません。",
    );
    expect(() => request("2027-02-01")).not.toThrow();
  });

  it("AC-E37 休職の期間は会社の規則によるので、休暇の申請を断らない", async () => {
    const dependencies = await setup();
    withAbsence(dependencies, {
      absencePeriods: [{ kind: "leaveOfAbsence", from: "2027-01-04" }],
    });

    expect(() =>
      submitRequest(dependencies, {
        applicantId: "E001",
        kind: "leave",
        targetDate: "2027-01-05",
        reason: "私用",
        correctedPunch: undefined,
        leave: { typeId: "annual", unit: "full" },
      }),
    ).not.toThrow();
  });
});
