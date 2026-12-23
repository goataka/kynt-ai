import { loadTestData } from "../demo/test-data";
import type { Dependencies } from "./dependencies";
import { importPcLogs, PcLogRuleError } from "./pc-log";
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

const csv = (...rows: string[]) =>
  ["番号,日付,ログオン,ログオフ", ...rows].join("\r\n");

describe("L-32 A-08 パソコンの記録の読み込み", () => {
  it("L-32 AC-A15 同じ人と日を置き換えると、前と後の時刻を1件ずつ監査ログに残す", async () => {
    const dependencies = await setup();
    const e002 = find(dependencies, "E002");
    importPcLogs(dependencies, e002, csv("E011,2026-12-01,07:30,21:10"));
    importPcLogs(
      dependencies,
      e002,
      csv("E011,2026-12-01,08:50,18:05", "E011,2026-12-03,09:00,18:00"),
    );

    const replaced = dependencies.repositories.auditLogs
      .list()
      .filter((log) => log.action === "pcLog.replace");
    expect(replaced).toHaveLength(1);
    expect(replaced[0]).toMatchObject({
      actorId: "E002",
      detail: "E011 2026-12-01",
      before: "ログオン 2026-12-01 07:30、ログオフ 2026-12-01 21:10",
      after: "ログオン 2026-12-01 08:50、ログオフ 2026-12-01 18:05",
    });
  });

  it("L-32 AC-A09 人事が読み込むと、同じ人と日は置き換え、件数と期間を監査ログに残す", async () => {
    const dependencies = await setup();
    const e002 = find(dependencies, "E002");

    expect(
      importPcLogs(
        dependencies,
        e002,
        csv("E011,2026-12-01,07:30,18:10", "E011,2026-12-02,08:55,"),
      ),
    ).toBe(2);
    importPcLogs(dependencies, e002, csv("E011,2026-12-01,08:50,18:05"));

    const logs = dependencies.repositories.pcLogs.listByEmployee("E011");
    expect(logs).toHaveLength(2);
    expect(logs.find((l) => l.date === "2026-12-01")?.logonAt).toBe(
      "2026-11-30T23:50:00.000Z",
    );
    expect(logs.find((l) => l.date === "2026-12-02")?.logoffAt).toBeUndefined();
    const log = dependencies.repositories.auditLogs.list().at(-1)!;
    expect([log.action, log.detail]).toEqual([
      "pcLog.import",
      "1件（2026-12-01から2026-12-01）",
    ]);
  });

  it("L-32 AC-A09 誤りが1行でもあれば1件も読み込まず、行の番号と理由を出す。人事・労務とシステム管理者のほかは読み込めない", async () => {
    const dependencies = await setup();
    const e002 = find(dependencies, "E002");
    expect(() =>
      importPcLogs(
        dependencies,
        e002,
        csv(
          "E011,2026-12-01,07:30,18:10",
          "E999,2026-12-01,07:30,18:10",
          "E011,12/2,07:30,18:10",
          "E011,2026-12-03,7時,18:10",
        ),
      ),
    ).toThrow(
      [
        "3行目：番号「E999」の従業員がいません。",
        "4行目：日付は年-月-日で入れてください。",
        "5行目：ログオンとログオフは時:分で入れてください。",
      ].join("\n"),
    );
    expect(dependencies.repositories.pcLogs.listByEmployee("E011")).toEqual([]);
    expect(() => importPcLogs(dependencies, e002, "番号,日付\r\n")).toThrow(
      "1行目は「番号,日付,ログオン,ログオフ」の見出しにしてください。",
    );
    expect(() =>
      importPcLogs(
        dependencies,
        find(dependencies, "E004"),
        csv("E011,2026-12-01,07:30,18:10"),
      ),
    ).toThrow(PcLogRuleError);
  });

  it("L-32 AC-A10 打刻とパソコンの記録が30分以上違う日に、勤務表の要確認にパソコンとの差が出る", async () => {
    const dependencies = await setup();
    importPcLogs(
      dependencies,
      find(dependencies, "E002"),
      csv("E011,2026-12-01,07:30,", "E011,2026-12-02,08:45,"),
    );
    const byDate = attentionByDateOf(
      dependencies,
      find(dependencies, "E011"),
      "2026-12",
    );

    // 試しのデータの E011 は9時に出勤する。12月1日は90分、12月2日は15分の差
    expect(byDate.get("2026-12-01")).toContain(
      "パソコンとの差（ログオンより出勤が90分遅い）",
    );
    expect(
      (byDate.get("2026-12-02") ?? []).some((flag) =>
        flag.startsWith("パソコンとの差"),
      ),
    ).toBe(false);
  });

  it("L-32 AC-A10 機能リファレンスのCSVの例を、2026年12月22日に読み込んだ試しのデータに読み込むと、E004 の12月1日だけに差が出る", async () => {
    const dependencies = await setup();
    importPcLogs(
      dependencies,
      find(dependencies, "E002"),
      csv("E004,2026-12-01,08:20,20:10", "E004,2026-12-02,12:50,00:05"),
    );
    const byDate = attentionByDateOf(
      dependencies,
      find(dependencies, "E004"),
      "2026-12",
    );
    const gaps = [...byDate.entries()].flatMap(([date, flags]) =>
      flags.filter((f) => f.startsWith("パソコンとの差")).map((f) => [date, f]),
    );
    expect(gaps).toEqual([
      ["2026-12-01", "パソコンとの差（ログオンより出勤が40分遅い）"],
    ]);
  });

  it("L-32 AC-A11 ログオフがログオンより前の時刻なら、翌日のログオフとして読む", async () => {
    const dependencies = await setup();
    importPcLogs(
      dependencies,
      find(dependencies, "E002"),
      csv("E009,2026-12-10,21:30,06:10"),
    );
    const [log] = dependencies.repositories.pcLogs.listByEmployee("E009");
    expect(log?.logoffAt).toBe("2026-12-10T21:10:00.000Z");
  });
});
