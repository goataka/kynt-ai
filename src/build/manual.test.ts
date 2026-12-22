import { readFileSync } from "node:fs";
import { join } from "node:path";
import { manualSectionOfTab } from "../ui/manual-links";
import {
  headingSlug,
  manualPages,
  manualTitle,
  renderManualBody,
  renderManualPage,
  rewriteManualLink,
} from "./manual";

function idsOf(html: string): Set<string> {
  return new Set([...html.matchAll(/\sid="([^"]*)"/g)].map((m) => m[1] ?? ""));
}

function hrefsOf(html: string): string[] {
  return [...html.matchAll(/\shref="([^"]*)"/g)].map((m) => m[1] ?? "");
}

const rendered = new Map(
  manualPages.map((page) => [
    page.name,
    renderManualBody(
      readFileSync(join(process.cwd(), page.source), "utf8"),
      page.source,
    ),
  ]),
);

describe("使い方のページ", () => {
  it("見出しの目印は GitHub と同じ形になる", () => {
    expect(headingSlug("人事・労務")).toBe("人事労務");
    expect(headingSlug("36協定")).toBe("36協定");
    expect(headingSlug("Hello World!")).toBe("hello-world");
  });

  it("サイトに載せる文書へのリンクはそのページへ、ほかの文書とリポジトリへのリンクは外し、窓口と外と目印はそのまま", () => {
    expect(rewriteManualLink("operations-guide.md#バックアップと戻し方")).toBe(
      "../operations-guide/#バックアップと戻し方",
    );
    expect(rewriteManualLink("feature-reference.md")).toBe(
      "../feature-reference/",
    );
    expect(rewriteManualLink("../release-notes.md#入っている機能")).toBe(
      "../release-notes/#入っている機能",
    );
    expect(
      rewriteManualLink("manual/feature-reference.md", "docs/release-notes.md"),
    ).toBe("../feature-reference/");
    expect(rewriteManualLink("release-procedure.md#切り戻し")).toBeUndefined();
    expect(
      rewriteManualLink("https://github.com/goataka/kynt-ai/pull/253"),
    ).toBeUndefined();
    expect(
      rewriteManualLink("https://github.com/goataka/kynt-ai"),
    ).toBeUndefined();
    expect(
      rewriteManualLink(
        "https://github.com/goataka/kynt-ai/discussions/categories",
      ),
    ).toBe("https://github.com/goataka/kynt-ai/discussions/categories");
    expect(rewriteManualLink("#申請")).toBe("#申請");
    expect(rewriteManualLink("https://example.com/a.md")).toBe(
      "https://example.com/a.md",
    );
  });

  it("開発の文書をそのまま載せたページには、開けない記録の断りを本文の前に出す", () => {
    const notes = manualPages.filter((page) => page.note !== undefined);
    expect(notes.map((page) => page.name)).toEqual([
      "release-notes",
      "legal-matrix",
      "personas",
      "acceptance-criteria",
    ]);
    const html = renderManualPage(
      notes[0]!,
      "# 題\n\n本文\n",
      "default-src 'none'",
    );
    expect(html).toMatch(
      /<p class="manual-note">この文書は、開発で使う文書をそのまま載せたもの/,
    );
    expect(
      renderManualPage(manualPages[0]!, "# 題\n", "default-src 'none'"),
    ).not.toContain("manual-note");
  });

  it("サイトに載せていない文書へのリンクは、リンクを外して文字だけを残す", () => {
    const html = renderManualBody(
      "[記録](../records/defects.md)と[**PR**](https://github.com/goataka/kynt-ai/pull/1)と[窓口](https://github.com/goataka/kynt-ai/discussions)",
    );
    expect(html).toContain("<p>記録と<strong>PR</strong>と<a href=");
    expect(html).not.toContain("defects.md");
    expect(html).not.toContain("/pull/1");
  });

  it("載せたページのどれも、リポジトリの文書へリンクしない（窓口を除く）", () => {
    for (const [name, html] of rendered) {
      const repositoryLinks = hrefsOf(html).filter(
        (href) =>
          href.startsWith("https://github.com/goataka/kynt-ai") &&
          !href.startsWith("https://github.com/goataka/kynt-ai/discussions"),
      );
      expect({ name, repositoryLinks }).toEqual({ name, repositoryLinks: [] });
    }
  });

  it("見出しに目印が付き、同じ見出しは番号で分ける。文書の中のHTMLは文字として出す", () => {
    const html = renderManualBody(
      "# 題\n\n## 申請\n\n## 申請\n\n<script>alert(1)</script>\n\n| a | b |\n| - | - |\n| 1 | 2 |\n",
    );
    expect(html).toContain('<h1 id="題">');
    expect(html).toContain('<h2 id="申請">');
    expect(html).toContain('<h2 id="申請-1">');
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toMatch(
      /<div class="table-scroll" tabindex="0"[^>]*>\n<table>/,
    );
  });

  it("ページには題、CSP、noindex があり、リポジトリへはリンクしない", () => {
    const html = renderManualPage(
      manualPages[0]!,
      "# 機能リファレンス\n\n本文\n",
      "default-src 'none'",
    );
    expect(html).toContain(
      "<title>機能リファレンス | kynt-ai（キンタイ）</title>",
    );
    expect(html).toContain(
      `<meta http-equiv="Content-Security-Policy" content="default-src 'none'" />`,
    );
    expect(html).toContain(
      '<meta name="robots" content="noindex, nofollow" />',
    );
    expect(html).not.toContain("https://github.com/goataka/kynt-ai/blob");
    expect(manualTitle("本文だけ")).toBe("使い方");
  });

  it("AC-K40 使い方のページの中とページの間のリンクの目印は、どれも行き先の見出しにある", () => {
    const broken: string[] = [];
    for (const [name, html] of rendered) {
      for (const href of hrefsOf(html)) {
        const decoded = decodeURIComponent(href);
        const local = decoded.match(/^#(.+)$/);
        const other = decoded.match(/^\.\.\/([^/]+)\/#(.+)$/);
        const target = local ? name : other?.[1];
        const id = local?.[1] ?? other?.[2];
        if (target === undefined || id === undefined) continue;
        const ids = rendered.get(target);
        if (!ids || !idsOf(ids).has(id)) broken.push(`${name}: ${decoded}`);
      }
    }
    expect(broken).toEqual([]);
  });

  it("AC-K40 どのタブの使い方のリンクも、機能リファレンスにある節を開く", () => {
    const ids = idsOf(rendered.get("feature-reference") ?? "");
    const missing = Object.values(manualSectionOfTab).filter(
      (section) => !ids.has(headingSlug(section)),
    );
    expect(missing).toEqual([]);
  });
});
