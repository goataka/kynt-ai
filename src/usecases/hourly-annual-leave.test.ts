import { loadTestData } from "../demo/test-data";
import { familyLeaveDayHoursOf } from "../domain/family-leave";
import {
  annualLeaveAmountText,
  hourlyAnnualLeaveMaxDays,
  LeaveUnit,
} from "../domain/leave";
import type { Dependencies } from "./dependencies";
import { familyLeaveDayHoursOn } from "./family-leave";
import { leaveSummaryOf } from "./leave";
import { payrollRowsOf } from "./payroll";
import { decideRequest, submitRequest } from "./requests";
import { saveHourlyAnnualLeaveAgreement, SettingsRuleError } from "./settings";
import { createTestDependencies } from "./test-dependencies";

/** 試しのデータ。日本時間の2026-12-20 09:00 */
async function setup() {
  const now = "2026-12-20T00:00:00Z";
  const { dependencies, store } = createTestDependencies(now);
  await loadTestData(store, new Date(now));
  // 試しのデータは時間単位の年休の協定を入れてあるので、協定の無い会社から始める
  const { settings } = dependencies.repositories;
  settings.save({ ...settings.get(), hourlyAnnualLeaveAgreement: undefined });
  return dependencies;
}

const find = (dependencies: Dependencies, id: string) =>
  dependencies.repositories.employees.list().find((e) => e.id === id)!;

const agreement = "時間単位年休の協定（2026-04-01締結）";

const apply = (dependencies: Dependencies, targetDate: string, hours: number) =>
  submitRequest(dependencies, {
    applicantId: "E007",
    kind: "leave",
    targetDate,
    reason: "通院",
    correctedPunch: undefined,
    leave: { typeId: "annual", unit: LeaveUnit.hours, hours },
  });

const approve = (dependencies: Dependencies, requestId: string) =>
  decideRequest(dependencies, {
    requestId,
    deciderId: "E003",
    decision: "approved",
    comment: "",
  });

describe("L-14 E-06 時間単位の年次有給休暇", () => {
  it("L-14 AC-E41 協定は人事・労務が決め、会社のルールの変更として監査ログに残る", async () => {
    const dependencies = await setup();
    expect(
      saveHourlyAnnualLeaveAgreement(
        dependencies,
        find(dependencies, "E002"),
        ` ${agreement} `,
        { reason: "協定を結んだ" },
      ),
    ).toBe(true);
    expect(
      dependencies.repositories.settings.get().hourlyAnnualLeaveAgreement,
    ).toBe(agreement);
    const log = dependencies.repositories.auditLogs.list().at(-1)!;
    expect(log.action).toBe("hourlyAnnualLeaveChanged");
    expect(log.before).toBe("なし（時間単位は使わない）");
    expect(log.after).toBe(agreement);
    expect(
      saveHourlyAnnualLeaveAgreement(
        dependencies,
        find(dependencies, "E002"),
        agreement,
      ),
    ).toBe(false);
    saveHourlyAnnualLeaveAgreement(
      dependencies,
      find(dependencies, "E002"),
      "",
    );
    expect(
      dependencies.repositories.settings.get().hourlyAnnualLeaveAgreement,
    ).toBeUndefined();
  });

  it.each([
    ["人事・労務でない人", "E004", agreement, "人事・労務とシステム管理者"],
    ["改行のある名前", "E002", "協定\n2026", "1行で"],
    ["長すぎる名前", "E002", "あ".repeat(61), "60文字まで"],
  ])("AC-E41 %s は断る", async (_, actorId, given, message) => {
    const dependencies = await setup();
    expect(() =>
      saveHourlyAnnualLeaveAgreement(
        dependencies,
        find(dependencies, actorId),
        given,
      ),
    ).toThrow(SettingsRuleError);
    expect(() =>
      saveHourlyAnnualLeaveAgreement(
        dependencies,
        find(dependencies, actorId),
        given,
      ),
    ).toThrow(message);
  });

  it("L-14 AC-E22 AC-E41 協定があると時間単位で取れ、残りは1日分の時間数で割った日数が減り、年5日の取得には数えない", async () => {
    const dependencies = await setup();
    saveHourlyAnnualLeaveAgreement(
      dependencies,
      find(dependencies, "E002"),
      agreement,
    );
    const e007 = find(dependencies, "E007");
    const dayHours = familyLeaveDayHoursOn(dependencies, e007, "2026-12-18");
    const before = leaveSummaryOf(dependencies, e007, "2026-12-20");

    const request = apply(dependencies, "2026-12-18", 2);
    expect(request.leave?.dayHours).toBe(dayHours);
    approve(dependencies, request.id);

    const after = leaveSummaryOf(dependencies, e007, "2026-12-20");
    expect(after.balance.remaining).toBeCloseTo(
      before.balance.remaining - 2 / dayHours,
    );
    expect(after.fiveDays.map(({ takenDays }) => takenDays)).toEqual(
      before.fiveDays.map(({ takenDays }) => takenDays),
    );
    const row = payrollRowsOf(
      dependencies,
      find(dependencies, "E002"),
      "2026-12",
    ).find(({ employeeId }) => employeeId === "E007")!;
    expect(row.annualLeaveHours).toBe(2);
  });

  it("AC-E23 AC-E41 1日分以上の時間数は断り、1年に5日分を超えると断る", async () => {
    const dependencies = await setup();
    saveHourlyAnnualLeaveAgreement(
      dependencies,
      find(dependencies, "E002"),
      agreement,
    );
    const dayHours = familyLeaveDayHoursOn(
      dependencies,
      find(dependencies, "E007"),
      "2027-01-04",
    );
    expect(() => apply(dependencies, "2027-01-04", dayHours)).toThrow("1日分");
    // 1日分に1時間足りない時間を、5日分まで入る回数だけ取る
    const each = dayHours - 1;
    const count = Math.floor((5 * dayHours) / each);
    const dates = [
      "2027-01-04",
      "2027-01-05",
      "2027-01-06",
      "2027-01-07",
      "2027-01-08",
      "2027-01-12",
      "2027-01-13",
    ];
    dates.slice(0, count).forEach((date) => apply(dependencies, date, each));
    expect(() => apply(dependencies, dates[count]!, each)).toThrow(
      "1年に5日分",
    );
  });
});

describe("L-14 E-06 時間単位の年休の1日分の時間数", () => {
  it("AC-E26 所定7時間30分の人は1日分を8時間とし、年5日分は40時間", () => {
    const dayHours = familyLeaveDayHoursOf(7 * 60 + 30);
    expect(dayHours).toBe(8);
    expect(hourlyAnnualLeaveMaxDays * dayHours).toBe(40);
  });

  it("AC-E22 端の出た残りは、1日分の時間数で日と時間に分けて読み、半日だけなら今までどおり日で読む", () => {
    expect(annualLeaveAmountText(10 - 2 / 8, 8)).toBe("9日と6時間");
    expect(annualLeaveAmountText(9.5, 8)).toBe("9.5日");
    expect(annualLeaveAmountText(10 - 2 / 6, 6)).toBe("9日と4時間");
  });
});
