import { describe, expect, it } from "vitest";
import { directColors } from "./check-style-tokens.mjs";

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
