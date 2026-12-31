import { loadTestData } from "../demo/test-data";
import type { Dependencies } from "./dependencies";
import { importEmployees } from "./employees";
import {
  premiumWageRowsOf,
  PremiumWageRuleError,
  recordHourlyWage,
} from "./premium-wage";
import { createTestDependencies } from "./test-dependencies";

async function setup(now = "2026-12-20T00:00:00Z") {
  const { dependencies, store } = createTestDependencies(now);
  await loadTestData(store, new Date(now));
  return { dependencies };
}

const find = (dependencies: Dependencies, id: string) =>
  dependencies.repositories.employees.list().find((e) => e.id === id)!;

describe("L-06 L-07 C-06 割増賃金の割増の分", () => {
  it("AC-C33 人事が1時間あたりの賃金を入れると、監査ログに入れたことが残り、額は残らない", async () => {
    const { dependencies } = await setup();
    recordHourlyWage(dependencies, find(dependencies, "E002"), "E004", 2000);

    expect(find(dependencies, "E004").hourlyWage).toBe(2000);
    expect(dependencies.repositories.auditLogs.list().at(-1)).toMatchObject({
      actorId: "E002",
      action: "employee.hourlyWage",
      targetId: "E004",
      before: "なし",
      after: "登録あり（額は記録しない）",
    });
    expect(
      JSON.stringify(dependencies.repositories.auditLogs.list().at(-1)),
    ).not.toContain("2000");

    recordHourlyWage(
      dependencies,
      find(dependencies, "E002"),
      "E004",
      undefined,
    );
    expect(find(dependencies, "E004").hourlyWage).toBeUndefined();
  });

  it("AC-C33 同じ賃金をもう一度登録しても、監査ログを重ねず、確定した月を未確定に戻さない", async () => {
    const { dependencies } = await setup();
    const { auditLogs } = dependencies.repositories;
    const register = (wage: number | undefined) =>
      recordHourlyWage(dependencies, find(dependencies, "E002"), "E004", wage);
    expect(register(undefined)).toBe(false);
    expect(register(2000)).toBe(true);
    const count = auditLogs.list().length;
    expect(register(2000)).toBe(false);
    expect(auditLogs.list()).toHaveLength(count);
    expect(register(2100)).toBe(true);
    expect(auditLogs.list()).toHaveLength(count + 1);
  });

  it.each([
    ["人事・労務でない人", "E004", 2000, "人事・労務とシステム管理者"],
    ["0円", "E002", 0, "整数"],
    ["円未満", "E002", 1500.5, "整数"],
    ["上限を超える", "E002", 100_001, "整数"],
  ])("AC-C33 %s は入れられない", async (_, actorId, wage, message) => {
    const { dependencies } = await setup();
    expect(() =>
      recordHourlyWage(dependencies, find(dependencies, actorId), "E004", wage),
    ).toThrow(PremiumWageRuleError);
    expect(() =>
      recordHourlyWage(dependencies, find(dependencies, actorId), "E004", wage),
    ).toThrow(message);
    expect(find(dependencies, "E004").hourlyWage).toBeUndefined();
  });

  it("AC-C31 月の割増の分は、給与向けの集計の時間に1時間あたりの賃金を掛けて出す。賃金の無い人は出さない", async () => {
    const { dependencies } = await setup("2026-12-31T00:00:00Z");
    const hr = find(dependencies, "E002");
    recordHourlyWage(dependencies, hr, "E009", 2000);

    const rows = premiumWageRowsOf(dependencies, hr, "2026-12");

    // E009 の12月分は、法定外510分、深夜1350分、法定休日720分
    expect(rows.find((r) => r.employeeId === "E009")).toMatchObject({
      hourlyWage: 2000,
      amounts: {
        overtime: 4_250,
        overSixtyHours: 0,
        legalHoliday: 8_400,
        night: 11_250,
        total: 23_900,
      },
    });
    expect(rows.find((r) => r.employeeId === "E004")).toMatchObject({
      hourlyWage: undefined,
      amounts: undefined,
    });
  });

  it("AC-C33 従業員のCSVを読み込み直しても、1時間あたりの賃金は消さない", async () => {
    const { dependencies } = await setup();
    const hr = find(dependencies, "E002");
    recordHourlyWage(dependencies, hr, "E004", 2000);
    const csv = [
      "番号,氏名,所属,上長の番号,代理承認者の番号,権限,勤務形態,入社日,退職日",
      "E004,試験 三郎,開発,E003,,従業員,W01,2024-04-01,",
    ].join("\r\n");

    importEmployees(dependencies, hr, csv);

    expect(find(dependencies, "E004").hourlyWage).toBe(2000);
  });
});
