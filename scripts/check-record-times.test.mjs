import { describe, expect, it } from "vitest";
import {
  futureUsageLogLines,
  futureWorkLogLines,
  jstToEpoch,
} from "./check-record-times.mjs";

const now = jstToEpoch("2026-12-16", "12:44");
const work = "# 作業記録\n\n## 2026-12-16\n\n- 12:05 AI、開発：前からある行\n";
const usage =
  "| 日付 | 始め | 終わり | 作業 |\n|---|---|---|---|\n| 2026-12-16 | 11:45 | 12:10 | 前からある行 |\n";

describe("D-012 記録の時刻が書いた時より先になっていないか", () => {
  it("D-012 作業記録で足した行の時刻が、コミットより5分を超えて先なら見つける", () => {
    const after = `${work}- 12:40 AI、開発：今の行\n- 13:25 AI、開発：先の行\n`;
    expect(futureWorkLogLines(work, after, now).map((p) => p.text)).toEqual([
      "- 13:25 AI、開発：先の行",
    ]);
  });

  it("D-012 5分以内の差と、元からある行は見逃す", () => {
    const after = `${work}- 12:48 AI、開発：時計の小さな差\n`;
    expect(futureWorkLogLines(work, after, now)).toEqual([]);
    const later = jstToEpoch("2026-12-16", "11:00");
    expect(futureWorkLogLines(work, work, later)).toEqual([]);
  });

  it("D-012 使用量の記録は終わりの時刻で見て、日をまたいだ行は次の日とみる", () => {
    const after = `${usage}| 2026-12-16 | 12:35 | 12:55 | 先の行 |\n| 2026-12-15 | 23:56 | 00:15 | 日をまたいだ行 |\n`;
    expect(futureUsageLogLines(usage, after, now).map((p) => p.text)).toEqual([
      "| 2026-12-16 | 12:35 | 12:55 | 先の行 |",
    ]);
  });

  it("D-012 main を取り込んで新しい日の節に入った前の日の行も見つける", () => {
    const nextMorning = jstToEpoch("2026-12-16", "08:28");
    expect(
      futureWorkLogLines(
        work,
        `${work}- 23:33 AI、開発：前の夜の作業\n`,
        nextMorning,
      ).map((p) => p.text),
    ).toEqual(["- 23:33 AI、開発：前の夜の作業"]);
  });
});
