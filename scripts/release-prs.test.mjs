import { describe, expect, it } from "vitest";
import { prNumbers } from "./release-prs.mjs";

describe("prNumbers（RT-02）", () => {
  it("件名の末尾の (#番号) を古い順に取り出し、番号の無いコミットは数えない", () => {
    const subjects = [
      "docs: 版 0.7.0 を付ける (#448)",
      "Merge branch 'main'",
      "fix: 打刻の直し (#441)",
      "docs: 本文で #440 に触れた",
    ].join("\n");
    expect(prNumbers(subjects)).toEqual([441, 448]);
  });
});
