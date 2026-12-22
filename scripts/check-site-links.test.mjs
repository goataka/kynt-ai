import { describe, expect, it } from "vitest";
import { repositoryLinksOf } from "./check-site-links.mjs";

describe("サイトの紹介のリンクの確かめ", () => {
  it("リポジトリとその文書へのリンクを見つける", () => {
    expect(
      repositoryLinksOf(
        '<p>説明</p>\n<a href="https://github.com/goataka/kynt-ai/blob/main/LICENSE">',
      ),
    ).toEqual([
      { line: 2, link: "https://github.com/goataka/kynt-ai/blob/main/LICENSE" },
    ]);
    expect(
      repositoryLinksOf('<a href="https://github.com/goataka/kynt-ai">'),
    ).toEqual([{ line: 1, link: "https://github.com/goataka/kynt-ai" }]);
  });

  it("窓口（Discussions）と、ほかのリポジトリは見つけない", () => {
    expect(
      repositoryLinksOf(
        '<a href="https://github.com/goataka/kynt-ai/discussions/categories">',
      ),
    ).toEqual([]);
    expect(
      repositoryLinksOf('<a href="https://github.com/goataka/kynt-ai-other">'),
    ).toEqual([]);
  });
});
