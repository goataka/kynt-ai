import { branchOfChangeFile, markBranch } from "./changes.mjs";
import { firstMissingLine, lostCollectedLine } from "./check-append-only.mjs";

const before = "# 作業記録\n\n- 08:00 一\n- 09:00 二\n";

describe("追記だけの記録の確かめ", () => {
  it("末尾に足しただけなら通る", () => {
    expect(firstMissingLine(before, `${before}- 10:00 三\n`)).toBeUndefined();
  });

  it("main を取り込んで、途中に新しい行が入っても通る", () => {
    const after = "# 作業記録\n\n- 08:00 一\n- 08:30 自分の行\n- 09:00 二\n";
    expect(firstMissingLine(before, after)).toBeUndefined();
  });

  it("前の行を書き換えると、その行を返す", () => {
    const after = "# 作業記録\n\n- 08:00 一（直した）\n- 09:00 二\n";
    expect(firstMissingLine(before, after)).toEqual({
      line: 3,
      text: "- 08:00 一",
    });
  });

  it("前の行を消すと、その行を返す", () => {
    const after = "# 作業記録\n\n- 09:00 二\n";
    expect(firstMissingLine(before, after)?.line).toBe(3);
  });

  it("前の行を入れ替えると、残っていない行を返す", () => {
    const after = "# 作業記録\n\n- 09:00 二\n- 08:00 一\n";
    expect(firstMissingLine(before, after)?.text).toBe("- 09:00 二");
  });
});

describe("集めて消した追記の行", () => {
  const file = "docs/changes/feat-a.usage-log.md";
  const row = (pr, note = "完了") =>
    `| 2026-12-29 | 10:00 | 10:10 | 作業 | 開発 | - | 約3回 | ${pr} | ${note} |`;

  it("D-080 集める時にブランチの印が入った行は、残っている行とみなす", () => {
    expect(
      lostCollectedLine(file, row("-"), row("ブランチ feat-a")),
    ).toBeUndefined();
    expect(lostCollectedLine(file, row("#1"), row("#1"))).toBeUndefined();
  });

  it("D-080 消えた行、ほかの欄が変わった行、ほかのブランチの印の行は見つける", () => {
    expect(lostCollectedLine(file, row("-"), "")).toBe(row("-"));
    expect(
      lostCollectedLine(file, row("-"), row("ブランチ feat-a", "未完了")),
    ).toBe(row("-"));
    expect(lostCollectedLine(file, row("-"), row("ブランチ feat-b"))).toBe(
      row("-"),
    );
    expect(lostCollectedLine(file, row("#1"), row("ブランチ feat-a"))).toBe(
      row("#1"),
    );
  });

  it("D-080 集める道具が書いた行を、そのまま確かめに通せる", () => {
    const collected = markBranch(row("-"), branchOfChangeFile(file));
    expect(collected).not.toBe(row("-"));
    expect(lostCollectedLine(file, row("-"), collected)).toBeUndefined();
  });

  it("作業記録は、同じ行がそのまま残っている時だけ通る", () => {
    const log = "docs/changes/feat-a.work-log.md";
    const text = "# 追記\n\n## 2026-12-29\n\n- 10:00 AI：作業";
    expect(lostCollectedLine(log, text, "- 10:00 AI：作業")).toBeUndefined();
    expect(lostCollectedLine(log, text, "- 10:01 AI：作業")).toBe(
      "- 10:00 AI：作業",
    );
  });
});
