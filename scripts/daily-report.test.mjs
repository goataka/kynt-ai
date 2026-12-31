import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { branchOfChangeFile, markBranch } from "./changes.mjs";
import {
  dailyReport,
  previousJapanDay,
  prLookup,
  rowsByRole,
  usagePath,
  usageText,
  withMissing,
} from "./daily-report.mjs";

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

describe("完了・未完了と PR を、PR の状態から出す", () => {
  const pulls = [
    { number: 10, head: { ref: "feat/a" }, state: "closed", merged_at: "x" },
    { number: 11, head: { ref: "feat/b" }, state: "open", merged_at: null },
    { number: 12, head: { ref: "feat/c" }, state: "closed", merged_at: null },
    { number: 3, head: { ref: "docs/b" }, state: "closed", merged_at: "x" },
  ];
  const row = (pr, note) =>
    `| 2026-12-25 | 10:00 | 10:10 | 作業 | 開発 | - | 目安：5回 | ${pr} | ${note} |`;

  it("追記のファイル名からブランチの印を入れ、マージした PR は完了、開いている PR は未完了、閉じた PR は閉じたと出す", () => {
    expect(branchOfChangeFile("docs/changes/feat-a.usage-log.md")).toBe(
      "feat-a",
    );
    const lines = [
      markBranch(row("-", "未完了（レビュー待ち）"), "feat-a"),
      markBranch(row("-", "未完了（レビュー待ち）"), "feat-b"),
      markBranch(row("-", "-"), "feat-c"),
      row("#3", "未完了（レビュー待ち）"),
      markBranch(row("-", "未完了（レビュー待ち）"), "feat-none"),
    ].join("\n");
    const rows = rowsByRole(lines, "2026-12-25", prLookup(pulls)).get("開発");
    expect(rows?.map((r) => [r.pr, r.status])).toEqual([
      ["#10", "完了（#10 をマージ）"],
      ["#11", "未完了（レビュー待ち）"],
      ["#12", "未完了（#12 を閉じた）"],
      ["#3", "完了（#3 をマージ）"],
      ["ブランチ feat-none", "未完了（レビュー待ち）"],
    ]);
  });

  it("同じブランチ名の PR が複数ある時は、一覧の先の（更新の新しい）方を引く", () => {
    const lookup = prLookup([
      { number: 20, head: { ref: "feat/a" }, state: "open", merged_at: null },
      { number: 10, head: { ref: "feat/a" }, state: "closed", merged_at: "x" },
    ]);
    expect(lookup("ブランチ feat-a")?.number).toBe(20);
  });

  it("PR の欄に番号がある行には、ブランチの印を入れない", () => {
    expect(markBranch(row("#3", "-"), "feat-a")).toContain("| #3 |");
  });
});

describe("使用量の記録の全文", () => {
  it("D-078 まとめた記録に無く、PRごとの記録だけにある日の活動も見つける", () => {
    const table = (row) =>
      `| 日付 | 開始 | 終了 | 作業 | 担当 | トークン | 目安 | PR | 備考 |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- |\n${row}\n`;
    const texts = {
      [usagePath]: table(
        "| 2026-12-25 | 09:00 | 09:10 | 前の日の作業 | 開発 | - | 目安 | #1 | 完了 |",
      ),
      "docs/changes/feat-a.usage-log.md": table(
        "| 2026-12-26 | 10:00 | 10:10 | 今日の作業 | 開発 | - | 目安 | - | 完了 |",
      ),
      "docs/changes/feat-a.work-log.md": "- 10:10 AI、開発：今日の作業",
    };
    const text = usageText(Object.keys(texts).slice(1), (path) => texts[path]);
    expect(rowsByRole(texts[usagePath], "2026-12-26").size).toBe(0);
    expect(rowsByRole(text, "2026-12-26").size).toBe(1);
    expect(rowsByRole(text, "2026-12-25").size).toBe(1);
  });
});

it("PR の番号に # を付け忘れた行も、PR の状態を引く", () => {
  const pr = { number: 7, merged_at: "x", state: "closed", head: { ref: "a" } };
  expect(prLookup([pr])("7")).toBe(pr);
});

describe("組織と統制のリポジトリ（kynt-ai-team）の記録も日次レポートに入れる", () => {
  const row = (work) =>
    `| 2026-12-22 | 12:00 | 12:05 | ${work} | 開発 | - | 目安：3回 | - | - |`;
  const teamWith = (dir) => {
    const team = mkdtempSync(join(tmpdir(), "team-"));
    mkdirSync(join(team, dir), { recursive: true });
    return team;
  };

  const pr = (number, ref, merged_at) => ({
    number,
    merged_at,
    state: "closed",
    head: { ref },
  });
  // この側にも同じ名前のブランチと同じ番号の PR がある時に、取り違えない
  const lookup = prLookup(
    [pr(2, "docs/rules", null)],
    [pr(2, "docs/rules", "2026-12-22T03:10:00Z")],
  );

  it("PRごとの記録を読み、team の PR の番号と状態を名前付きで出す", () => {
    const team = teamWith("docs/changes");
    writeFileSync(
      join(team, "docs/changes/docs-rules.usage-log.md"),
      [
        row("決まりを移す"),
        row("番号も書いた行").replace("| - | - |", "| 2 | - |"),
      ].join("\n"),
    );
    const text = usageText([], undefined, team);
    const rows = [...rowsByRole(text, "2026-12-22", lookup).values()]
      .flat()
      .filter((r) => ["決まりを移す", "番号も書いた行"].includes(r.work));
    expect(rows).toHaveLength(2);
    for (const found of rows) {
      expect(found.pr).toBe("kynt-ai-team#2");
      expect(found.status).toBe("完了（kynt-ai-team#2 をマージ）");
    }
  });

  it("team の集めた後の記録も読み、この側の同じ番号や同じ名前のブランチと取り違えない", () => {
    const team = teamWith("docs/records");
    writeFileSync(
      join(team, "docs/records/usage-log.md"),
      [
        "# 使用量の記録",
        row("番号の行").replace("| - | - |", "| #2 | - |"),
        row("ブランチの行").replace("| - | - |", "| ブランチ docs-rules | - |"),
      ].join("\n"),
    );
    const rows = [
      ...rowsByRole(
        usageText([], undefined, team),
        "2026-12-22",
        lookup,
      ).values(),
    ]
      .flat()
      .filter((r) => ["番号の行", "ブランチの行"].includes(r.work));
    expect(rows.map((r) => r.status)).toEqual([
      "完了（kynt-ai-team#2 をマージ）",
      "完了（kynt-ai-team#2 をマージ）",
    ]);
  });

  it("team の作業の文の番号に team の名前を付け、名前の書いてある番号と D-093 のような番号は変えない（D-102）", () => {
    const team = teamWith("docs/changes");
    writeFileSync(
      join(team, "docs/changes/docs-rules.usage-log.md"),
      [
        row("#28 のレビューの指摘を直す（kynt-ai の D-093）"),
        row("版を上げる（#5、kynt-ai の #644、kynt-ai-team の #7）"),
      ].join("\n"),
    );
    const works = [
      ...rowsByRole(
        usageText([], undefined, team),
        "2026-12-22",
        lookup,
      ).values(),
    ]
      .flat()
      .map((r) => r.work);
    expect(works).toContain(
      "kynt-ai-team#28 のレビューの指摘を直す（kynt-ai の D-093）",
    );
    expect(works).toContain(
      "版を上げる（kynt-ai-team#5、kynt-ai の #644、kynt-ai-team の #7）",
    );
  });

  it("team にまだ無い大きい番号は kynt-ai のものなので、名前を付けない（D-102）", () => {
    const team = teamWith("docs/changes");
    writeFileSync(
      join(team, "docs/changes/docs-handoff.usage-log.md"),
      [row("#716 と #717 を足す"), row("#38 と kynt-ai #12 を足す")].join("\n"),
    );
    const text = usageText([], undefined, team, 38);
    expect(text).toContain("| #716 と #717 を足す |");
    expect(text).toContain("| kynt-ai-team#38 と kynt-ai #12 を足す |");
    // 番号が分からない時は、どれも team のものと見る
    expect(usageText([], undefined, team)).toContain("| kynt-ai-team#716 と");
  });

  it("team を読めない時は、この側に活動が無い日も、読めなかったことを出す", () => {
    const report = withMissing("", "2026-12-22", "記録");
    expect(report).toContain("# 2026-12-22 の日次レポート（自動）");
    expect(report).toContain("kynt-ai-team の記録は読めなかった");
    expect(withMissing("", "2026-12-22", "")).toBe("");
  });

  it("team を取り出していない時は、この側の記録だけを読む", () => {
    expect(usageText([], () => "この側", "無いフォルダ")).toBe("この側");
  });
});
