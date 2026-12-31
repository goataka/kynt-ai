import { describe, expect, it } from "vitest";
import { secondsOf, splitTests, testsOf, timesOf } from "./e2e-shards.mjs";

const listOf = (rows, total = rows.length) =>
  [
    "Listing tests:",
    ...rows.map((row) => `  ${row}`),
    `Total: ${total} tests in 3 files`,
  ].join("\n");
const row = (project, file, title) =>
  `[${project}] › ${file}:12:3 › まとまり › ${title}`;

describe("E2E の試験を台ごとに分ける（RT-52）", () => {
  const rows = [
    ...Array.from({ length: 30 }, (_, i) =>
      row("パソコン", "approval-repeat.spec.ts", `続けて押す：${i}`),
    ),
    ...Array.from({ length: 60 }, (_, i) =>
      row("パソコン", `short-${i % 7}.spec.ts`, `短い ${i}`),
    ),
    ...Array.from({ length: 9 }, (_, i) =>
      row("Safari", "smoke.spec.ts", `主な流れ ${i}`),
    ),
  ];
  const tests = testsOf(listOf(rows));
  const times = {
    "パソコン approval-repeat.spec.ts": 20,
    "Safari smoke.spec.ts": 10,
  };

  it("どの試験も、どれか1台にちょうど1回入る", () => {
    for (const count of [1, 2, 3, 4]) {
      const lines = splitTests(tests, count, times).flatMap((part) =>
        part.tests.map(({ line }) => line),
      );
      expect(lines).toHaveLength(rows.length);
      expect(new Set(lines)).toEqual(new Set(rows));
    }
  });

  it("長い試験が1つのファイルに集まっていても、台の終わる時がそろう", () => {
    const seconds = splitTests(tests, 3, times).map((part) => part.seconds);
    // Firefox と Safari を入れない台は、入れる分（60秒）まで早く終わってよい
    expect(Math.max(...seconds) - Math.min(...seconds)).toBeLessThanOrEqual(60);
    // 数で前から3つに分けると、1台目は 600秒になる
    expect(Math.max(...seconds)).toBeLessThan(330);
  });

  it("同じ一覧からは、いつも同じ分け方になる", () => {
    expect(splitTests(tests, 3, times)).toEqual(splitTests(tests, 3, times));
  });

  it("件数が合わない時と、同じ行がある時は、漏らさずに止まる", () => {
    expect(() => testsOf(listOf(rows, rows.length + 1))).toThrow(
      "試験の一覧を読めません",
    );
    expect(() => testsOf(listOf([rows[0], rows[0]]))).toThrow("同じ行");
  });

  it("時間は実行のログの平均。表に無い時は、パソコンの同じファイルから見込む", () => {
    const log = [
      "2026-12-31T21:44:28Z   ✓    1 [パソコン] › e2e/a.spec.ts:16:5 › 名前 (2 件) @UC-04 (3.0s)",
      "2026-12-31T21:44:28Z   ✓    2 [パソコン] › e2e/a.spec.ts:20:5 › 名前 @UC-04 (1.0m)",
      "2026-12-31T21:44:28Z   ✘    3 [パソコン] › e2e/a.spec.ts:30:5 › 落ちた (9.0s)",
      "2026-12-31T21:44:28Z   ✓    4 [Safari（影響するユースケース）] › e2e/a.spec.ts:16:5 › 名前 (9.0s)",
    ].join("\n");
    const table = timesOf(log);
    expect(table).toEqual({ "パソコン a.spec.ts": 31.5 });
    const of = (project, file) => secondsOf({ project, file }, table);
    expect(of("パソコン", "a.spec.ts")).toBe(31.5);
    expect(of("Firefox（影響するユースケース）", "a.spec.ts")).toBe(47.25);
    expect(of("パソコン", "new.spec.ts")).toBe(5);
  });
});
