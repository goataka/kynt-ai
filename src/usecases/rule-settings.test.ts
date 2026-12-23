import { loadTestData } from "../demo/test-data";
import type { Dependencies } from "./dependencies";
import { importRuleSettings, ruleSettingsFileOf } from "./rule-settings";
import { createTestDependencies } from "./test-dependencies";

/** 試しのデータ。日本時間の2026-12-22 12:00 */
async function setup() {
  const now = "2026-12-22T03:00:00Z";
  const { dependencies, store } = createTestDependencies(now);
  await loadTestData(store, new Date(now));
  return { dependencies, store };
}

const find = (dependencies: Dependencies, id: string) =>
  dependencies.repositories.employees.list().find((e) => e.id === id)!;

/** 今のルールの書き出しに、変えたい項目を重ねる */
function fileWith(dependencies: Dependencies, change: Record<string, unknown>) {
  return JSON.stringify({
    ...(JSON.parse(ruleSettingsFileOf(dependencies)) as object),
    ...change,
  });
}

describe("K-28 会社のルールの設定ファイル", () => {
  it("AC-K62 人事・労務が、勤務間インターバルと給与向けのCSVの書き出しの決まりを変えた設定ファイルを読み込むと、その2つだけが変わり、勤怠の記録は変わらず、会社のルールの変更として監査ログに残る", async () => {
    const { dependencies, store } = await setup();
    const { repositories } = dependencies;
    const punches = store.read("punches").length;
    const requests = repositories.requests.list().length;
    const json = fileWith(dependencies, {
      restIntervalMinutes: 540,
      closedPayrollExportOnly: true,
    });

    const changed = importRuleSettings(
      dependencies,
      find(dependencies, "E002"),
      json,
      { reason: "就業規則の改定", approval: "社長決裁" },
    );

    expect(changed).toEqual([
      "給与向けのCSVの書き出しの決まり",
      "勤務間インターバル",
    ]);
    expect(repositories.settings.get().restIntervalMinutes).toBe(540);
    expect(repositories.settings.get().closedPayrollExportOnly).toBe(true);
    expect(store.read("punches")).toHaveLength(punches);
    expect(repositories.requests.list()).toHaveLength(requests);
    const logs = repositories.auditLogs
      .list()
      .filter(({ action }) =>
        ["restIntervalChanged", "payrollExportRuleChanged"].includes(action),
      );
    expect(logs).toHaveLength(2);
    expect(
      logs.every(({ reason }) => reason === "就業規則の改定（承認：社長決裁）"),
    ).toBe(true);
  });

  it("AC-K62 書き出したファイルをそのまま読み込むと、何も変わらず、監査ログも増えない", async () => {
    const { dependencies } = await setup();
    const before = dependencies.repositories.auditLogs.list().length;

    const changed = importRuleSettings(
      dependencies,
      find(dependencies, "E002"),
      ruleSettingsFileOf(dependencies),
    );

    expect(changed).toEqual([]);
    expect(dependencies.repositories.auditLogs.list()).toHaveLength(before);
  });

  it("AC-K62 項目を書かなければ、その項目は今のまま。月末締めは null で書き、今と同じなら変えない", async () => {
    const { dependencies } = await setup();
    const before = JSON.parse(ruleSettingsFileOf(dependencies)) as Record<
      string,
      unknown
    >;

    const changed = importRuleSettings(
      dependencies,
      find(dependencies, "E002"),
      JSON.stringify({
        format: "kynt-ai-rules",
        version: 1,
        closingDay: null,
        restIntervalMinutes: 600,
      }),
    );

    expect(changed).toEqual(["勤務間インターバル"]);
    const after = JSON.parse(ruleSettingsFileOf(dependencies)) as Record<
      string,
      unknown
    >;
    expect(after).toEqual({ ...before, restIntervalMinutes: 600 });
  });

  it("L-04 AC-K63 法令の上限を超える36協定の入ったファイルは、画面と同じ理由で断られ、前の項目も含めて何も変わらない", async () => {
    const { dependencies, store } = await setup();
    const before = ruleSettingsFileOf(dependencies);
    const current = JSON.parse(before) as {
      overtimeAgreement: Record<string, unknown>;
    };
    const json = fileWith(dependencies, {
      restIntervalMinutes: 600,
      overtimeAgreement: {
        ...current.overtimeAgreement,
        monthlyLimitMinutes: 50 * 60,
      },
    });

    expect(() =>
      store.transaction(() =>
        importRuleSettings(dependencies, find(dependencies, "E002"), json),
      ),
    ).toThrow("月の上限は45時間までです。");
    expect(ruleSettingsFileOf(dependencies)).toBe(before);
  });

  it("L-05 AC-K63 特別条項の月の上限が100時間を超える設定ファイルは、画面と同じ理由で断られ、何も変わらない", async () => {
    const { dependencies, store } = await setup();
    const before = ruleSettingsFileOf(dependencies);
    const current = JSON.parse(before) as {
      overtimeAgreement: Record<string, unknown>;
    };
    const json = fileWith(dependencies, {
      overtimeAgreement: {
        ...current.overtimeAgreement,
        specialClause: {
          yearlyLimitMinutes: 720 * 60,
          monthlyWithHolidayCapMinutes: 110 * 60,
          monthsPerYear: 6,
        },
      },
    });

    expect(() =>
      store.transaction(() =>
        importRuleSettings(dependencies, find(dependencies, "E002"), json),
      ),
    ).toThrow("特別条項の月の上限は、休日労働を含めて100時間未満です。");
    expect(ruleSettingsFileOf(dependencies)).toBe(before);
  });

  it("AC-F35 L-52 運転の業務の人の年の上限を入れた設定ファイルを読み込める。960時間を超える値は断られる", async () => {
    const { dependencies, store } = await setup();
    const current = JSON.parse(ruleSettingsFileOf(dependencies)) as {
      overtimeAgreement: Record<string, unknown>;
    };
    const withDriver = (hours: number) =>
      fileWith(dependencies, {
        overtimeAgreement: {
          ...current.overtimeAgreement,
          specialClause: {
            yearlyLimitMinutes: 720 * 60,
            monthlyWithHolidayCapMinutes: 100 * 60,
            monthsPerYear: 6,
            driverYearlyLimitMinutes: hours * 60,
          },
        },
      });

    expect(() =>
      store.transaction(() =>
        importRuleSettings(
          dependencies,
          find(dependencies, "E002"),
          withDriver(961),
        ),
      ),
    ).toThrow("運転の業務の人の特別条項の年の上限は、960時間までです。");
    store.transaction(() =>
      importRuleSettings(
        dependencies,
        find(dependencies, "E002"),
        withDriver(900),
      ),
    );
    expect(
      dependencies.repositories.settings.get().overtimeAgreement.specialClause
        ?.driverYearlyLimitMinutes,
    ).toBe(900 * 60);
  });

  it("AC-K63 従業員は読み込めない。形の違うファイルや知らない項目は、直し方とともに断られる", async () => {
    const { dependencies } = await setup();
    const hr = find(dependencies, "E002");

    expect(() =>
      importRuleSettings(
        dependencies,
        find(dependencies, "E004"),
        fileWith(dependencies, { restIntervalMinutes: 600 }),
      ),
    ).toThrow("人事・労務とシステム管理者");
    expect(() => importRuleSettings(dependencies, hr, "{")).toThrow(
      "JSONとして読めませんでした",
    );
    expect(() =>
      importRuleSettings(dependencies, hr, JSON.stringify({ employees: [] })),
    ).toThrow('format は "kynt-ai-rules"');
    expect(() =>
      importRuleSettings(
        dependencies,
        hr,
        fileWith(dependencies, { punches: [] }),
      ),
    ).toThrow("読み込めない項目があります：punches");
    expect(() =>
      importRuleSettings(
        dependencies,
        hr,
        fileWith(dependencies, { leaveTypes: [{ id: "x" }] }),
      ),
    ).toThrow("休暇の種類（leaveTypes）");
  });
});
