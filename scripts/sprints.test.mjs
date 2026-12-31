import { describe, expect, it } from "vitest";
import {
  misformattedSprintRecords,
  missingSprintRecords,
  sprintOf,
  sprintRecords,
  sprintSection,
  workLogText,
} from "./sprints.mjs";

const log = (...lines) => `# 作業記録\n\n${lines.join("\n")}\n`;

describe("スプリントの記録", () => {
  it("時刻から区切りを決める。7時より前は前の日の夜に入る", () => {
    expect(
      [
        ["2026-12-29", "06:59"],
        ["2026-12-29", "07:00"],
        ["2026-12-29", "11:59"],
        ["2026-12-29", "12:00"],
        ["2026-12-29", "18:00"],
        ["2026-12-29", "22:00"],
        ["2027-01-01", "03:00"],
      ].map(([date, time]) => sprintOf(date, time)),
    ).toEqual([
      "12/28 夜",
      "12/29 朝",
      "12/29 朝",
      "12/29 昼",
      "12/29 夕方",
      "12/29 夜",
      "12/31 夜",
    ]);
  });

  it("目標と振り返りの文を区切りごとに読む", () => {
    const text = log(
      "## 2026-12-29",
      "- 12:05 AI、計画：スプリント（12/29 昼）の目標：差し戻しを減らす",
      "- 18:02 AI、計画：スプリント（12/29 昼）の振り返り：2件できた",
      "- 18:03 AI、計画：スプリントの決まりを直した",
    );
    expect([...sprintRecords(text)]).toEqual([
      ["12/29 昼", { 目標: "差し戻しを減らす", 振り返り: "2件できた" }],
    ]);
  });

  it("作業のある区切りだけ、目標と振り返りの書き漏れを出す。最後の区切りの振り返りは求めない", () => {
    const text = log(
      "## 2026-12-28",
      "- 23:10 AI、開発：直した",
      "## 2026-12-29",
      "- 12:05 AI、計画：スプリント（12/29 昼）の目標：差し戻しを減らす",
      "- 13:00 AI、開発：直した",
      "- 19:00 AI、開発：直した",
    );
    expect(missingSprintRecords(text, "2026-12-29")).toEqual([
      "12/28 夜 の目標",
      "12/28 夜 の振り返り",
      "12/29 昼 の振り返り",
      "12/29 夕方 の目標",
    ]);
    expect(missingSprintRecords(text, "2026-12-27")).toEqual([]);
    expect(sprintSection(text, "2026-12-29")).toContain(
      "- **いちばん新しい目標**：12/29 昼：差し戻しを減らす",
    );
    expect(sprintSection(text, "2026-12-27")).toContain(
      "- **2026-12-27 の書き漏れ**：無い",
    );
  });

  it("最後に作業した区切りの振り返りが無いままなら、次に作業した日に1回だけ出す。夕方の分も、休みをはさんだ分も抜けない", () => {
    const both = (sprint) => [
      `- 23:00 AI、計画：スプリント（${sprint}）の目標：a`,
      `- 23:01 AI、計画：スプリント（${sprint}）の振り返り：b`,
    ];
    const text = log(
      "## 2026-12-28",
      "- 18:05 AI、計画：スプリント（12/28 夕方）の目標：a",
      ...both("12/28 夜"),
      "## 2026-12-29",
      "- 08:00 AI、計画：スプリント（12/29 朝）の目標：a",
      "## 2026-12-31",
      "- 13:00 AI、計画：スプリント（12/31 昼）の目標：a",
    );
    const missingOf = (day) => missingSprintRecords(text, day);
    expect(missingOf("2026-12-28")).toEqual([]);
    expect(missingOf("2026-12-29")).toEqual(["12/28 夕方 の振り返り"]);
    expect(missingOf("2026-12-30")).toEqual([]);
    expect(missingOf("2026-12-31")).toEqual(["12/29 朝 の振り返り"]);
  });

  it("作業記録を読めなかった時は、書き漏れが無いとは出さない", () => {
    expect(sprintSection("", "2026-12-29").join("\n")).toContain(
      "作業記録を読めなかった",
    );
  });

  it("PRごとの記録がどの順に並んでいても、書いた時刻のいちばん新しい目標を出す", () => {
    const text = log(
      "## 2026-12-29",
      "- 18:05 AI、計画：スプリント（12/29 夕方）の目標：後の目標",
      "## 2026-12-29",
      "- 12:05 AI、計画：スプリント（12/29 昼）の目標：前の目標",
    );
    expect(sprintSection(text, "2026-12-29")).toContain(
      "- **いちばん新しい目標**：12/29 夕方：後の目標",
    );
  });

  it("決まった形でない目標と振り返りを見つける。2026年の記録と、引用でない正しい行は見つけない", () => {
    const text = log(
      "## 2026-12-31",
      "- 12:10 AI、計画：スプリント（12/31 朝、07:08 から 12:10）の振り返り：前の記録",
      "## 2027-01-01",
      "- 07:20 AI、計画：スプリント（1/1 朝）の目標：正しい",
      "- 07:21 AI、計画：スプリント（1/1 朝、07:00 から 11:00）の振り返り：時刻つき",
      "- 07:22 AI、計画：版を凍結した。スプリント（1/1 昼）の目標：途中に続けた",
      "- 07:23 AI、計画：スプリントの記録が抜けた。わけは…",
    );
    expect(misformattedSprintRecords(text).map(({ time }) => time)).toEqual([
      "07:21",
      "07:22",
    ]);
  });

  it("まとめた記録と、PRごとの作業記録の両方を読む", () => {
    const text = workLogText(
      ["docs/changes/a.work-log.md", "docs/changes/a.usage-log.md"],
      (path) => `<${path}>`,
    );
    expect(text).toBe(
      "<docs/records/work-log.md>\n<docs/changes/a.work-log.md>",
    );
  });
});
