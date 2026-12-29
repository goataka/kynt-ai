import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  anchorsOf,
  linksOf,
  slugify,
  brokenLinks,
} from "./check-doc-links.mjs";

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

describe("kynt-ai から写した意思決定の記録", () => {
  const make = (text, listedText = text) => {
    const root = mkdtempSync(join(tmpdir(), "links-"));
    const dir = join(root, "docs/records/decisions");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "0001-a.md"), text);
    writeFileSync(
      join(root, "docs/records/decisions-origin.sha256"),
      `# 一覧\n${createHash("sha256").update(listedText).digest("hex")}  0001-a.md\n`,
    );
    return root;
  };

  it("写しのままなら、フォルダの外へのリンクの行き先は無くてもよい", () => {
    expect(brokenLinks(make("[外](../../requirements/a.md)\n"))).toEqual([]);
  });

  it("フォルダの中へのリンクと、一字でも変わった写しは、今までどおり確かめる", () => {
    expect(brokenLinks(make("[中](0002-b.md)\n"))).toHaveLength(1);
    expect(
      brokenLinks(make("[外](../../requirements/a.md)\n", "元の中身\n")),
    ).toHaveLength(1);
  });

  it("一覧に、記録ではない場所のファイルを書いても、外れない", () => {
    const root = make("中身\n");
    const readme = "[無い](docs/nai.md)\n";
    writeFileSync(join(root, "README.md"), readme);
    const hash = createHash("sha256").update(readme).digest("hex");
    writeFileSync(
      join(root, "docs/records/decisions-origin.sha256"),
      `${hash}  ../../../README.md\n`,
    );
    expect(brokenLinks(root)).toHaveLength(1);
  });

  it("一覧に無い記録（0055 から）は、今までどおり確かめる", () => {
    const root = make("中身\n");
    writeFileSync(
      join(root, "docs/records/decisions/0055-c.md"),
      "[外](../../requirements/a.md)\n",
    );
    expect(brokenLinks(root)).toHaveLength(1);
  });
});
