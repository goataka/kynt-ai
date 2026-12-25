import { describe, expect, it } from "vitest";
import {
  directColors,
  importedPathsOf,
  undefinedTokens,
} from "./check-style-tokens.mjs";

describe("画面の色が見た目の決まりの変数で書かれているか", () => {
  it("変数を決める行の色の値は通す", () => {
    expect(directColors(":root {\n  --bg: #ffffff;\n}\n")).toEqual([]);
  });

  it("変数を使わずに書いた色の値を、行の番号とともに返す", () => {
    const css = "a {\n  color: var(--accent);\n  background: #fff;\n}\n";

    expect(directColors(css)).toEqual([{ line: 3, text: "background: #fff;" }]);
  });

  it("rgb() などの書き方も見つける", () => {
    expect(directColors("b { color: rgb(0 0 0); }")).toHaveLength(1);
  });

  it("注釈の中の色の値は見ない", () => {
    expect(
      directColors("/* 前は #555 だった */\na { color: var(--text); }"),
    ).toEqual([]);
  });
});

describe("決めていない変数の確かめ", () => {
  it("同じファイルで決めていない変数を見つけ、決めた変数は見つけない", () => {
    const css =
      ":root {\n  --border: #ccc;\n}\n.a {\n  border: 1px solid var(--border);\n  border-left: 4px solid var(--border-strong);\n  order: var(--bar-order, 50);\n}";
    expect(undefinedTokens(css)).toEqual(["--border-strong"]);
  });

  it("差し色のように、@import で読むファイルで決めた変数は、決めた変数として数える。読まない変数は今までどおり落とす", () => {
    const css =
      '@import url("../brand.css");\n:root {\n  --highlight: var(--brand-color);\n  --x: var(--nowhere);\n}';
    expect(importedPathsOf(css, "public/about/about.css")).toEqual([
      "public/brand.css",
    ]);
    expect(undefinedTokens(css, ["--brand-color"])).toEqual(["--nowhere"]);
    expect(
      importedPathsOf('@import "../../public/brand.css";', "src/ui/styles.css"),
    ).toEqual(["public/brand.css"]);
  });
});
