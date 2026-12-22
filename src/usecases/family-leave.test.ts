import { loadTestData } from "../demo/test-data";
import { LeaveUnit } from "../domain/leave";
import type { Dependencies } from "./dependencies";
import { importEmployees, saveEmployee, toEmployeeCsv } from "./employees";
import { familyLeaveSummaryOf } from "./family-leave";
import { decideRequest, RequestRuleError, submitRequest } from "./requests";
import { saveLeaveTypes, SettingsRuleError } from "./settings";
import { createTestDependencies } from "./test-dependencies";

/** 試しのデータ。日本時間の2026-12-20 09:00 */
async function setup() {
  const now = "2026-12-20T00:00:00Z";
  const { dependencies, store } = createTestDependencies(now);
  await loadTestData(store, new Date(now));
  return dependencies;
}

const find = (dependencies: Dependencies, id: string) =>
  dependencies.repositories.employees.list().find((e) => e.id === id)!;

const setCounts = (
  dependencies: Dependencies,
  childCareCount: number,
  familyCareCount = 0,
) =>
  saveEmployee(dependencies, find(dependencies, "E002"), {
    ...find(dependencies, "E007"),
    childCareCount,
    familyCareCount,
  });

const apply = (
  dependencies: Dependencies,
  targetDate: string,
  typeId = "childCare",
  unit: LeaveUnit = LeaveUnit.full,
) =>
  submitRequest(dependencies, {
    applicantId: "E007",
    kind: "leave",
    targetDate,
    reason: "子の通院の付き添い",
    correctedPunch: undefined,
    leave: { typeId, unit },
  });

describe("E-10 子の看護等休暇と介護休暇", () => {
  it("L-51 AC-E35 対象の人数が登録されていない人は申請できず、理由を出す", async () => {
    const dependencies = await setup();
    setCounts(dependencies, 0);
    expect(() => apply(dependencies, "2027-01-04")).toThrow(
      "子の看護等休暇の対象の子の人数が登録されていません。人事・労務に登録を頼んでください。",
    );
    expect(() => apply(dependencies, "2027-01-04", "familyCare")).toThrow(
      RequestRuleError,
    );
  });

  it("L-51 AC-E35 対象が1人なら年度の5日まで申請でき、承認待ちも数えて6日目は出せない", async () => {
    const dependencies = await setup();
    setCounts(dependencies, 1);
    const first = apply(dependencies, "2027-01-04");
    decideRequest(dependencies, {
      requestId: first.id,
      deciderId: "E003",
      decision: "approved",
      comment: "",
    });
    ["2027-01-05", "2027-01-06", "2027-01-07"].forEach((date) =>
      apply(dependencies, date),
    );
    apply(dependencies, "2027-01-08", "childCare", LeaveUnit.morning);
    apply(dependencies, "2027-01-08", "childCare", LeaveUnit.afternoon);
    expect(() => apply(dependencies, "2027-01-12")).toThrow(
      "2026-04-01から2027-03-31の年度に使える子の看護等休暇は5日です。承認待ちも数えると足りません。",
    );
    // 年度が変われば、また5日取れる
    expect(() => apply(dependencies, "2027-04-05")).not.toThrow();
  });

  it("L-55 AC-E33 対象の家族が2人なら介護休暇は年10日。子の看護等休暇とは別に数える", async () => {
    const dependencies = await setup();
    setCounts(dependencies, 1, 2);
    const statuses = familyLeaveSummaryOf(
      dependencies,
      find(dependencies, "E007"),
    );
    expect(statuses.map(({ typeId, days }) => [typeId, days])).toEqual([
      ["childCare", 5],
      ["familyCare", 10],
    ]);
  });

  it("AC-E36 人事・労務が対象の人数を入れると監査ログに残り、整数でない人数は入れられない", async () => {
    const dependencies = await setup();
    setCounts(dependencies, 2);
    const log = dependencies.repositories.auditLogs.list().at(-1)!;
    expect(log.after).toContain("看護の対象の子 2人");
    expect(() => setCounts(dependencies, 1.5)).toThrow(
      "子の看護等休暇の対象の子の人数は0以上の整数で入れてください。",
    );
    expect(() => setCounts(dependencies, -1)).toThrow();
    // CSVの読み込みでは人数を変えない
    importEmployees(
      dependencies,
      find(dependencies, "E002"),
      toEmployeeCsv(dependencies.repositories.employees.list()),
    );
    expect(find(dependencies, "E007").childCareCount).toBe(2);
  });

  it("AC-E36 どちらの対象も0人の人には、休暇の画面に出さない", async () => {
    const dependencies = await setup();
    setCounts(dependencies, 0);
    expect(
      familyLeaveSummaryOf(dependencies, find(dependencies, "E007")),
    ).toEqual([]);
  });

  it("子の看護等休暇と介護休暇は、休暇の種類から外せない", async () => {
    const dependencies = await setup();
    const { leaveTypes } = dependencies.repositories.settings.get();
    expect(() =>
      saveLeaveTypes(
        dependencies,
        find(dependencies, "E002"),
        leaveTypes.filter(({ id }) => id !== "familyCare"),
      ),
    ).toThrow(SettingsRuleError);
  });
});
