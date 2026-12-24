import { testEmployees } from "../demo/test-data";
import { recordPunch } from "./punch";
import { submitRequest } from "./requests";
import { createTestDependencies } from "./test-dependencies";

/** 業務日付は 2026-12-14（月）の 09:00 */
function setup() {
  const { dependencies } = createTestDependencies("2026-12-14T00:00:00Z");
  testEmployees.forEach((e) => dependencies.repositories.employees.save(e));
  return dependencies;
}

const lastAfter = (dependencies: ReturnType<typeof setup>) =>
  dependencies.repositories.auditLogs.list().at(-1)?.after ?? "";

describe("I-03 監査ログの変更後に、英語の値や内部の番号を出さない（D-060）", () => {
  it("AC-I04 打刻は日本の日付と時刻で残り、打刻のボタンで入れたことが分かる", () => {
    const dependencies = setup();
    recordPunch(dependencies, {
      employeeId: "E009",
      kind: "clockIn",
      location: "office",
    });
    expect(lastAfter(dependencies)).toBe(
      "出勤 出社 2026-12-14 09:00（打刻のボタン）",
    );
  });

  it("AC-I04 打刻修正の申請は、直す時刻を日本の日付と時刻で残す", () => {
    const dependencies = setup();
    submitRequest(dependencies, {
      applicantId: "E009",
      kind: "punchCorrection",
      targetDate: "2026-12-11",
      reason: "退勤を押し忘れた",
      plannedMinutes: undefined,
      correctedPunch: {
        kind: "clockOut",
        location: "office",
        punchedAt: "2026-12-11T09:00:00Z",
        replacesPunchId: undefined,
      },
    });
    expect(lastAfter(dependencies)).toContain("退勤 2026-12-11 18:00");
    expect(lastAfter(dependencies)).not.toMatch(/T\d{2}:\d{2}|Z/);
  });

  it("AC-I04 休暇の申請は、休暇の種類を名前で残す", () => {
    const dependencies = setup();
    submitRequest(dependencies, {
      applicantId: "E009",
      kind: "leave",
      targetDate: "2026-12-18",
      reason: "私用",
      correctedPunch: undefined,
      plannedMinutes: undefined,
      leave: { typeId: "annual", unit: "full" },
    });
    expect(lastAfter(dependencies)).toContain("年次有給休暇");
    expect(lastAfter(dependencies)).not.toContain("annual");
  });
});
