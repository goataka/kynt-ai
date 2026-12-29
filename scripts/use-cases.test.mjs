import { describe, expect, it } from "vitest";
import { affected, summary } from "./affected-use-cases.mjs";
import { problems } from "./check-use-cases.mjs";
import { globToRegExp, parseUseCases, tagsIn } from "./use-cases.mjs";

const markdown = [
  "| UC | 利用者像 | 目的 | 主な流れ | 要件 | 検証のシナリオ | 影響する場所 |",
  "| --- | --- | --- | --- | --- | --- | --- |",
  "| UC-01 | P-01 経営者 | 目的 | 流れ | K-12 | V-01 | `public/index.html`、`public/about/**` |",
  "| UC-02 | P-07 監査 | 目的 | 流れ | I-01 | V-11、V-27 | `src/ui/AuditPanel.tsx` |",
  "",
  "## 全部に影響する場所",
  "",
  "- `src/ui/App.tsx`",
  "",
  "## 影響を見ない場所",
  "",
  "- `src/testing/**`",
  "",
  "## 検証に使う権限と人",
  "",
  "`e2e/not-shared.ts`",
].join("\n");

describe("ユースケースの一覧を読む", () => {
  it("行と、全部に影響する場所を取り出す", () => {
    const { useCases, sharedPlaces } = parseUseCases(markdown);
    expect(useCases.map((u) => u.id)).toEqual(["UC-01", "UC-02"]);
    expect(useCases[1]).toEqual({
      id: "UC-02",
      personas: ["P-07"],
      scenarios: ["V-11", "V-27"],
      places: ["src/ui/AuditPanel.tsx"],
    });
    expect(sharedPlaces).toEqual(["src/ui/App.tsx"]);
  });

  it("* は1つの階層の中、** はその下のすべてに当たる", () => {
    expect(
      globToRegExp("public/about/**").test("public/about/releases/index.html"),
    ).toBe(true);
    expect(globToRegExp("src/*.ts").test("src/ui/App.tsx")).toBe(false);
    expect(globToRegExp("src/ui/App.tsx").test("src/ui/AppXtsx")).toBe(false);
  });

  it("e2e のタグを取り出す", () => {
    expect(tagsIn('test("x", { tag: ["@UC-01", "@P-04"] }, () => {})')).toEqual(
      ["UC-01", "P-04"],
    );
  });
});

describe("影響するユースケース", () => {
  it("変わったファイルに当たるユースケースと、シナリオと、絞り込みを返す", () => {
    const result = affected(markdown, ["src/ui/AuditPanel.tsx", "docs/a.md"]);
    expect(result.useCases.map((u) => u.id)).toEqual(["UC-02"]);
    expect(result.scenarios).toEqual(["V-11", "V-27"]);
    expect(new RegExp(result.grep).test("監査 @UC-02")).toBe(true);
    expect(new RegExp(result.grep).test("@UC-020")).toBe(false);
  });

  it("全部に影響する場所が変わると、すべてになる", () => {
    const result = affected(markdown, ["src/ui/App.tsx"]);
    expect(result.all).toBe(true);
    expect(result.useCases).toHaveLength(2);
  });

  it("一覧のどこにも当たらない src のファイルが変わると、安全のためすべてになる", () => {
    const result = affected(markdown, ["src/ui/format.ts"]);
    expect(result.all).toBe(true);
    expect(result.unmapped).toEqual(["src/ui/format.ts"]);
    expect(result.useCases).toHaveLength(2);
    expect(summary(result)).toContain("src/ui/format.ts");
  });

  it("影響を見ない場所だけが変わると、無しになる", () => {
    const result = affected(markdown, ["src/testing/volume.ts"]);
    expect(result.all).toBe(false);
    expect(result.useCases).toHaveLength(0);
  });

  it("当たらない時は無しと書き、絞り込みは空にする", () => {
    const result = affected(markdown, ["docs/a.md"]);
    expect(result.grep).toBe("");
    expect(summary(result)).toContain("無し");
  });
});

describe("一覧とタグの食い違い", () => {
  const base = {
    useCasesMarkdown: markdown,
    personasMarkdown: "| P-01 | 経営者 |\n| P-07 | 監査 |",
    scenariosMarkdown: "| V-01 | a |\n| V-11 | b |\n| V-27 | c |",
    criteriaMarkdown: "| AC-A01 | 条件 | 結果 | A-01、UC-01 |",
    e2eTags: [{ file: "e2e/a.spec.ts", tags: ["UC-01", "UC-02", "P-01"] }],
    files: [
      "public/index.html",
      "public/about/index.html",
      "src/ui/AuditPanel.tsx",
      "src/ui/App.tsx",
      "src/testing/volume.ts",
    ],
  };

  it("食い違いが無ければ空", () => {
    expect(problems(base)).toEqual([]);
  });

  it("受け入れ基準の要件の欄に一覧に無いユースケースがある時と、一覧に受け入れ基準の番号を書いた時に見つける", () => {
    expect(
      problems({
        ...base,
        criteriaMarkdown:
          "| AC-A01 | UC-99 の人 | 出る | A-01、UC-01、UC-98 |\n| AC-A02 | 条件 | 結果 | A-02 |",
      }),
    ).toEqual(["AC-A01：UC-98 は一覧にありません"]);

    const written = markdown.replace("| K-12 |", "| K-12、AC-A01 |");
    expect(problems({ ...base, useCasesMarkdown: written })).toEqual([
      "UC-01：受け入れ基準の番号は、一覧でなく docs/requirements/acceptance-criteria.md の「要件」の欄に UC-01 と書きます",
    ]);
  });

  it("タグの無いユースケース、一覧に無いタグ、無いシナリオ、無いパスを見つける", () => {
    const found = problems({
      ...base,
      scenariosMarkdown: "| V-01 | a |\n| V-11 | b |",
      e2eTags: [{ file: "e2e/a.spec.ts", tags: ["UC-01", "UC-09", "P-05"] }],
      files: [
        "src/ui/AuditPanel.tsx",
        "src/ui/App.tsx",
        "src/testing/volume.ts",
        "src/ui/format.ts",
      ],
    });
    expect(found).toEqual([
      'UC-02：タグ "@UC-02" の付いた e2e のテストがありません',
      "UC-02：V-27 は検証のシナリオにありません",
      "src/ui/format.ts：どのユースケースにも、全部に影響する場所にも、影響を見ない場所にも当たりません",
      "影響する場所の public/index.html に当たるファイルがありません",
      "影響する場所の public/about/** に当たるファイルがありません",
      "e2e/a.spec.ts：@UC-09 は一覧にありません",
      "e2e/a.spec.ts：@P-05 は利用者像にありません",
    ]);
  });
});
