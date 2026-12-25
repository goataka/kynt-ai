import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { bodyProblems } from "./check-pr-body.mjs";

const template = readFileSync(".github/pull_request_template.md", "utf8");

/** 雛形の印と根拠を埋めた本文 */
const filled = (kind) =>
  template
    .replace(`- [ ] ${kind}\n`, `- [x] ${kind}\n`)
    .replace(
      /^- \[ \] (S13 [^：]*)：（報告した時刻を書く[^）]*）$/m,
      "- [x] $1：19:30",
    )
    .replace(/^- \[ \] (S\d+ [^：]*)：（根拠を書く）$/gm, "- [x] $1：根拠")
    .concat("\n作ったセッション：session-a\n");

describe("D-011 PRを出す前の本文の確かめ", () => {
  it("D-011 雛形の行を埋めた本文は、レビューの記録のほかはそろっている", () => {
    expect(
      bodyProblems({
        body: filled("機能"),
        prFiles: [
          "src/a.ts",
          "docs/records/work-log.md",
          "docs/records/usage-log.md",
        ],
      }),
    ).toEqual([]);
  });

  it("D-011 手順の記録が印の無い形（- S1 …：…）だと、どの手順も無いと分かる", () => {
    const body = filled("機能").replace(/^- \[x\] (S\d+)/gm, "- $1");
    expect(
      bodyProblems({
        body,
        prFiles: [
          "src/a.ts",
          "docs/records/work-log.md",
          "docs/records/usage-log.md",
        ],
      }),
    ).toContain("S1：手順の記録の行がありません");
  });

  it("D-011 対象外に理由が無いと分かる。レビューの記録が無いことは出さない", () => {
    const body = filled("機能").replace(
      /^(- \[x\] S4 [^：]*)：根拠$/m,
      "$1：対象外",
    );
    const found = bodyProblems({
      body,
      prFiles: [
        "src/a.ts",
        "docs/records/work-log.md",
        "docs/records/usage-log.md",
      ],
    });
    expect(found).toEqual(["S4：対象外の理由が書いてありません"]);
  });
});
