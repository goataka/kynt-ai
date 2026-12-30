import { buildReports } from "./parts-report.mjs";

const a = "a".repeat(40);
const b = "b".repeat(40);
const report = (title) =>
  `## ${title}\n\n- **結果**：すべて満たす\n\n### part@1.0.0\n\n| 基準 | 結果と根拠 |\n| --- | --- |\n`;

describe("部品の報告", () => {
  it("前に報告したコミットからの差だけを判定し、増えた時だけ、記録と知らせを作る", () => {
    const seen = [];
    const { files, notice } = buildReports({
      state: { "kynt-ai": a, "kynt-ai-team": a },
      heads: { "kynt-ai": b, "kynt-ai-team": b },
      date: "2026-12-30",
      judge: ({ name }, base) => {
        seen.push([name, base]);
        return name === "kynt-ai" ? report("部品の判定：kynt-ai") : "\n";
      },
    });
    expect(seen).toEqual([
      ["kynt-ai", a],
      ["kynt-ai-team", a],
    ]);
    expect(files.map((f) => f.file)).toEqual([
      "2026-12-30-kynt-ai-bbbbbbb.md",
    ]);
    expect(files[0].text).toContain("aaaaaaa から bbbbbbb まで");
    expect(notice).toContain("すべて満たす");
    expect(notice).toContain(
      "](https://github.com/goataka/kynt-ai/blob/reports/parts/2026-12-30-kynt-ai-bbbbbbb.md)",
    );
    expect(notice).not.toContain("| 基準 |");
  });

  it("main が進んでいないリポジトリは見ない", () => {
    const judge = () => {
      throw new Error("見てはいけない");
    };
    const same = { "kynt-ai": a, "kynt-ai-team": b };
    expect(
      buildReports({ state: same, heads: same, date: "2026-12-30", judge }),
    ).toEqual({ files: [], notice: "" });
  });

  it("初めての時は、両方のリポジトリのすべての部品を判定する", () => {
    const bases = [];
    const { files } = buildReports({
      state: {},
      heads: { "kynt-ai": a, "kynt-ai-team": b },
      date: "2026-12-30",
      judge: ({ name }, base) => {
        bases.push(base);
        return report(name);
      },
    });
    expect(bases).toEqual([undefined, undefined]);
    expect(files).toHaveLength(2);
    expect(files[1].text).toContain("bbbbbbb のすべて");
  });
});
