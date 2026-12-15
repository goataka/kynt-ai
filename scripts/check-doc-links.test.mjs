import { anchorsOf, linksOf, slugify } from "./check-doc-links.mjs";

describe("slugify", () => {
  it("GitHub と同じく、全角の括弧と記号を除き、空白をハイフンにする", () => {
    expect(slugify("3回目（使いやすさ）")).toBe("3回目使いやすさ");
    expect(slugify("Before and After")).toBe("before-and-after");
    expect(slugify("`code` の扱い")).toBe("code-の扱い");
  });
});

describe("anchorsOf", () => {
  it("同じ見出しには番号を付け、コードの中の # は見出しにしない", () => {
    const markdown = [
      "# 題",
      "## 記録",
      "```",
      "# コメント",
      "```",
      "## 記録",
    ].join("\n");
    expect([...anchorsOf(markdown)]).toEqual(["題", "記録", "記録-1"]);
  });
});

describe("linksOf", () => {
  it("行の番号と一緒にリンク先を取り出し、インラインのコードは除く", () => {
    const markdown = [
      "[a](x.md#見出し) と `[b](y.md)`",
      "[c](https://example.com)",
    ].join("\n");
    expect(linksOf(markdown)).toEqual([
      { target: "x.md#見出し", line: 1 },
      { target: "https://example.com", line: 2 },
    ]);
  });
});
