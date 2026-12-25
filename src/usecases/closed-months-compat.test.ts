import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createCollectionRepositories } from "../data/collection-repositories";
import type { CollectionName } from "../data/collection-store";
import { createMemoryStore } from "../data/memory/memory-store";
import type { Dependencies } from "./dependencies";
import { payrollRowsOf } from "./payroll";
import { monthlyTimesheetOf } from "./timesheet";

/**
 * 前の版で締めた月の集計と給与向けの集計が、版を上げても変わらないことを確かめる（D-065 の再発防止）
 * 締めた月の集計は締めた時の値を持たず、打刻から計算し直すため、計算を変えると締めた月の値も変わりうる
 * 控え：版 0.8.0 の試しのデータに、出勤を忘れた日、夜勤、2日にまたがる打刻を足し、8月から11月を全員締めたデータ（data）と、
 * 版 0.8.0 の作り（fa2ba6e）でそのデータから出した集計（expected）
 * 新しい版で足した項目は比べず、前の版にあった項目の値だけを比べる。値が変わる直しは、締めた月を前の作りのまま出す形にする
 * 版ごとに控えを足し、すべての版の控えと比べる。足し方は docs/pre-release.md の RP-03
 * 控えを書く時：その版の作りで CLOSED_FIXTURE_WRITE=版 を付けて動かすと、その版の expected を書く
 */
const fixtures = "src/usecases/fixtures";
const versions = readdirSync(fixtures)
  .map((name) => name.match(/^closed-months-(.+)\.data\.json$/)?.[1])
  .filter((v) => v !== undefined);
const months = ["2026-08", "2026-09", "2026-10", "2026-11"];

function outputsOf(dataPath: string) {
  const data = JSON.parse(readFileSync(dataPath, "utf8")) as Record<
    string,
    unknown[]
  >;
  const store = createMemoryStore();
  for (const [name, items] of Object.entries(data)) {
    store.write(name as CollectionName, items);
  }
  const dependencies: Dependencies = {
    repositories: createCollectionRepositories(store),
    now: () => new Date("2026-12-20T00:00:00Z"),
    createId: () => "id",
  };
  const employees = dependencies.repositories.employees.list();
  const hr = employees.find((e) => e.id === "E002")!;
  const out: Record<string, unknown> = {};
  for (const month of months) {
    for (const employee of employees) {
      const { days, ...totals } = monthlyTimesheetOf(
        dependencies,
        employee,
        month,
      ).result;
      out[`${employee.id} ${month} 勤務表`] = {
        ...totals,
        days: days.map((d) => [
          d.date,
          d.dayType,
          d.actualMinutes,
          d.legalOvertimeMinutes,
          d.nightMinutes,
          d.legalHolidayMinutes,
        ]),
      };
    }
    out[`${month} 給与向けの集計`] = payrollRowsOf(dependencies, hr, month);
  }
  return out;
}

/** 前の版の値（expected）にある項目のうち、今の値が違うものの場所 */
function changedOf(before: unknown, now: unknown, path: string): string[] {
  if (Array.isArray(before)) {
    if (!Array.isArray(now) || now.length !== before.length) return [path];
    return before.flatMap((b, i) => changedOf(b, now[i], `${path}[${i}]`));
  }
  if (before !== null && typeof before === "object") {
    if (now === null || typeof now !== "object") return [path];
    return Object.entries(before).flatMap(([key, value]) =>
      changedOf(value, (now as Record<string, unknown>)[key], `${path}.${key}`),
    );
  }
  return before === now
    ? []
    : [`${path}（${String(before)} → ${String(now)}）`];
}

describe("L-20 前の版で締めた月は、版を上げても集計が変わらない", () => {
  it("D-065 控えが1つはある", () => {
    expect(versions.length).toBeGreaterThan(0);
  });

  it.each(versions)(
    "D-065 版 %s で締めた月の勤務表の集計と給与向けの集計が、その版の値と同じ",
    (version) => {
      const dataPath = `${fixtures}/closed-months-${version}.data.json`;
      const expectedPath = `${fixtures}/closed-months-${version}.expected.json`;
      const now = outputsOf(dataPath);
      if (process.env.CLOSED_FIXTURE_WRITE === version) {
        // 1つの集計を1行にして、控えを小さく、違いを行で読めるようにする
        const lines = Object.entries(now).map(
          ([key, value]) => `${JSON.stringify(key)}:${JSON.stringify(value)}`,
        );
        writeFileSync(expectedPath, `{\n${lines.join(",\n")}\n}\n`);
      }
      const expected = JSON.parse(readFileSync(expectedPath, "utf8")) as Record<
        string,
        unknown
      >;
      expect(Object.keys(expected).length).toBeGreaterThan(100);
      const changed = Object.entries(expected).flatMap(([key, value]) =>
        changedOf(value, now[key], key),
      );
      expect(changed).toEqual([]);
    },
  );
});
