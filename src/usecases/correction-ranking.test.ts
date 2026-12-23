import { loadTestData } from "../demo/test-data";
import { correctionRankingOf } from "./correction-ranking";
import type { Dependencies } from "./dependencies";
import { importPcLogs } from "./pc-log";
import { createTestDependencies } from "./test-dependencies";

/** 試しのデータ。日本時間の2026-12-22 12:00 */
async function setup() {
  const now = "2026-12-22T03:00:00Z";
  const { dependencies, store } = createTestDependencies(now);
  await loadTestData(store, new Date(now));
  return dependencies;
}

const find = (dependencies: Dependencies, id: string) =>
  dependencies.repositories.employees.list().find((e) => e.id === id)!;

describe("L-32 I-05 修正と違いの多い人", () => {
  it("L-32 AC-I08 承認された打刻修正、申請との違い、パソコンとの差を人ごとに数え、合計の多い順に、ある人だけを出す", async () => {
    const dependencies = await setup();
    const before = correctionRankingOf(dependencies, "2026-12");
    const e004 = before.find((row) => row.employee.id === "E004");

    importPcLogs(
      dependencies,
      find(dependencies, "E002"),
      ["番号,日付,ログオン,ログオフ", "E004,2026-12-01,08:20,20:10"].join(
        "\r\n",
      ),
    );
    const after = correctionRankingOf(dependencies, "2026-12");
    const row = after.find((r) => r.employee.id === "E004")!;

    expect(row.pcGapDays).toBe((e004?.pcGapDays ?? 0) + 1);
    expect(
      after.every((r) => r.corrections + r.discrepancyDays + r.pcGapDays > 0),
    ).toBe(true);
    const totals = after.map(
      (r) => r.corrections + r.discrepancyDays + r.pcGapDays,
    );
    expect(totals).toEqual(totals.toSorted((a, b) => b - a));
  });

  it("L-32 AC-I08 承認されていない打刻修正と、その月の分の期間の外の打刻修正は数えない", async () => {
    const dependencies = await setup();
    const requests = dependencies.repositories.requests.list();
    const counted = requests.filter(
      (r) =>
        r.kind === "punchCorrection" &&
        r.status === "approved" &&
        r.targetDate.startsWith("2026-12"),
    );
    const total = correctionRankingOf(dependencies, "2026-12").reduce(
      (sum, r) => sum + r.corrections,
      0,
    );
    expect(total).toBe(counted.length);
  });
});
