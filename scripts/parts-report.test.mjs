import { readdirSync, readFileSync } from "node:fs";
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
    expect(files.map((f) => f.file)).toEqual(["2026-12-30-kynt-ai-bbbbbbb.md"]);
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

describe("部品の判定と報告のワークフロー", () => {
  const read = (name) => readFileSync(`.github/workflows/${name}.yml`, "utf8");

  it("PRで部品を入れるワークフローは、どれも、入れる前に判定する", () => {
    // E2E が判定の前に入れていたのに、CI だけを見て気づかなかった（#660 のレビュー）
    const installs = readdirSync(".github/workflows")
      .filter((file) => file.endsWith(".yml"))
      .map((file) => [file, readFileSync(`.github/workflows/${file}`, "utf8")])
      .filter(
        ([, text]) =>
          /^  pull_request:/m.test(text) && text.includes("pnpm install"),
      );
    expect(installs.map(([file]) => file)).toEqual(
      expect.arrayContaining(["ci.yml", "e2e.yml"]),
    );
    for (const [file, text] of installs) {
      const before = text.slice(0, text.indexOf("pnpm install"));
      expect(before, file).toContain("uses: ./.github/actions/parts-check");
    }
    expect(
      readFileSync(".github/actions/parts-check/action.yml", "utf8"),
    ).toContain('scripts/parts.mjs" check');
  });

  it("reports ブランチに書くワークフローは、書く時が重なったら取り直して置き直す", () => {
    for (const name of ["parts-report", "status-digest"])
      expect(read(name), name).toMatch(
        /for _ in 1 2 3; do[\s\S]+push -q origin reports; then exit 0; fi[\s\S]+exit 1/,
      );
  });

  it("Slack への知らせは、部品の報告の後に動き、その成果物を読む", () => {
    const report = read("parts-report");
    const notice = read("notice");
    const [, name] = /^name: (.+)$/m.exec(report);
    expect(/workflows: \[(.+)\]/.exec(notice)[1].split(", ")).toContain(name);
    expect(report).toContain("name: parts-report");
    expect(notice).toContain("source/notice.md");
    // 成果物の名前は、ワークフローのファイルの名前から決める。有るのに取れない時は落ちる
    expect(notice).toContain('name=$(basename "$SOURCE" .yml)');
    expect(read("release-criteria")).toContain("name: release-criteria");
    expect(notice).not.toContain("continue-on-error");
  });
});
