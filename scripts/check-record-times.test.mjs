import { describe, expect, it } from "vitest";
import {
  blameTimes,
  futureUsageLogLines,
  futureWorkLogLines,
  jstToEpoch,
  missingHeadingLines,
} from "./check-record-times.mjs";

const now = jstToEpoch("2026-12-16", "12:44");
const work = "# 作業記録\n\n## 2026-12-16\n\n- 12:05 AI、開発：前からある行\n";
const usage =
  "| 日付 | 始め | 終わり | 作業 |\n|---|---|---|---|\n| 2026-12-16 | 11:45 | 12:10 | 前からある行 |\n";

describe("D-012 記録の時刻が書いた時より先になっていないか", () => {
  it("D-012 作業記録で足した行の時刻が、コミットより2分を超えて先なら見つける", () => {
    const after = `${work}- 12:40 AI、開発：今の行\n- 13:25 AI、開発：先の行\n`;
    expect(futureWorkLogLines(work, after, now).map((p) => p.text)).toEqual([
      "- 13:25 AI、開発：先の行",
    ]);
  });

  it("D-012 2分以内の差と、元からある行は見逃す", () => {
    const after = `${work}- 12:46 AI、開発：時計の小さな差\n`;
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

  it("RT-09 3分先の行は見つける（05:04 と書いて 05:00 にコミットした誤り）", () => {
    const after = `${work}- 12:47 AI、開発：3分先の行\n`;
    expect(futureWorkLogLines(work, after, now).map((p) => p.text)).toEqual([
      "- 12:47 AI、開発：3分先の行",
    ]);
  });

  it("RT-09 行ごとに、その行を足したコミットの時刻と比べる。後のコミットの時刻で見逃さない", () => {
    const after = `${work}- 12:40 AI、開発：先に足した行\n- 13:30 AI、開発：後で足した行\n`;
    const lineTimes = (line) =>
      line === 6 ? now : jstToEpoch("2026-12-16", "13:30");
    expect(futureWorkLogLines(work, after, lineTimes)).toEqual([]);
    const tooLate = `${work}- 13:00 AI、開発：先に足した、先の時刻の行\n- 13:30 AI、開発：後で足した行\n`;
    expect(
      futureWorkLogLines(work, tooLate, lineTimes).map((p) => p.text),
    ).toEqual(["- 13:00 AI、開発：先に足した、先の時刻の行"]);
  });

  it("RT-09 git blame の出力から、行ごとのコミットの時刻を読む", () => {
    const a = "a".repeat(40);
    const b = "b".repeat(40);
    const porcelain = [
      `${a} 1 1 1`,
      "committer-time 100",
      "\tline1",
      `${b} 1 2 1`,
      "committer-time 200",
      "\tline2",
      `${a} 2 3`,
      "\tline3",
    ].join("\n");
    const times = blameTimes(porcelain);
    expect([times[1], times[2], times[3]]).toEqual([100000, 200000, 100000]);
  });

  it("D-056 日付が変わった後の行を、その日の見出しを足さずに前の日の節に書くと見つける", () => {
    const committed = jstToEpoch("2026-12-17", "05:01");
    const after = `${work}- 23:50 AI、開発：前の夜の行\n- 05:00 AI、開発：次の日の朝の行\n`;
    expect(
      missingHeadingLines(work, after, committed).map((p) => p.text),
    ).toEqual(["- 05:00 AI、開発：次の日の朝の行"]);
  });

  it("D-056 その日の見出しの下に書いた行は見逃す", () => {
    const committed = jstToEpoch("2026-12-17", "05:01");
    const after = `${work}- 23:50 AI、開発：前の夜の行\n\n## 2026-12-17\n\n- 05:00 AI、開発：次の日の朝の行\n`;
    expect(missingHeadingLines(work, after, committed)).toEqual([]);
  });
});
