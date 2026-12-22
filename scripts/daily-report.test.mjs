import { describe, expect, it } from "vitest";
import { dailyReport, previousJapanDay, rowsByRole } from "./daily-report.mjs";

const log = [
  "| 日付 | 開始 | 終了 | 作業 | 担当 | トークン | 目安 | PR | 備考 |",
  "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
  "| 2026-12-21 | 09:00 | 09:10 | 前の日 | 開発 | - | 目安：5回 | #1 | - |",
  "| 2026-12-22 | 10:00 | 10:30 | 機能A | 開発、品質 | - | 目安：ツール呼び出し 30回 | #2 | 未完了（レビュー待ち） |",
  "| 2026-12-22 | 11:00 | 11:05 | 文書B | 運用 | 12000 | - | #3 | 完了 |",
].join("\n");

describe("日次レポートを決まった手順で作る", () => {
  it("その日の行だけを担当ごとにまとめ、トークンが無い時は目安を出す", () => {
    const groups = rowsByRole(log, "2026-12-22");
    expect([...groups.keys()]).toEqual(["開発、品質", "運用"]);
    expect(groups.get("開発、品質")?.[0]).toEqual({
      time: "10:00から10:30",
      work: "機能A",
      tokens: "目安：ツール呼び出し 30回",
      status: "未完了（レビュー待ち）",
      pr: "#2",
    });
    expect(groups.get("運用")?.[0]?.tokens).toBe("12000");
  });

  it("役割ごとの節と、レビューの記録の数と結果を出す", () => {
    const report = dailyReport(log, "2026-12-22", [
      "問題なし",
      "問題なし",
      "直してほしい",
    ]);
    expect(report).toContain("# 2026-12-22 の日次レポート（自動）");
    expect(report).toContain("## 開発、品質");
    expect(report).toContain("## 運用");
    expect(report).toContain(
      "レビューの記録：3件（問題なし 2件、直してほしい 1件）",
    );
    expect(report).not.toContain("前の日");
  });

  it("活動が無い日は何も出さない", () => {
    expect(dailyReport(log, "2026-12-20", [])).toBe("");
  });

  it("日本時間の前の日を返す", () => {
    expect(previousJapanDay(new Date("2026-12-22T21:20:00Z"))).toBe(
      "2026-12-22",
    );
    expect(previousJapanDay(new Date("2026-12-22T14:00:00Z"))).toBe(
      "2026-12-21",
    );
  });
});
