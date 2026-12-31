import { describe, expect, it } from "vitest";
import {
  advancedBody,
  candidateBody,
  photoProblem,
} from "./release-candidate.mjs";

describe("リリース候補を作る前の、紹介ページの写真", () => {
  const base = "3f616ee0000000000000000000000000000000ff";

  it("撮った後に文書だけが変わり、違いが無ければ、止めない", () => {
    expect(
      photoProblem({
        base,
        patch: "",
        changed: ["docs/release-decision/0.14.0.md", "README.md"],
      }),
    ).toBeUndefined();
  });

  it.each([
    ["撮っていない", { base: undefined, patch: "", changed: [] }, "記録が"],
    [
      "撮った後に画面が変わった",
      { base, patch: "", changed: ["docs/a.md", "src/ui/HrPanel.tsx"] },
      "src/ui/HrPanel.tsx",
    ],
    [
      "撮った後に、画面の試しデータや撮り方が変わった",
      { base, patch: "", changed: ["e2e/quick-guide.spec.ts"] },
      "e2e/quick-guide.spec.ts",
    ],
    [
      "写真が画面と違うまま",
      { base, patch: "diff --git a/x.webp", changed: [] },
      "取り込む：写真",
    ],
  ])("%s時は、直し方を出して止める", (_, input, words) => {
    const problem = photoProblem(input);
    expect(problem).toContain(words);
    expect(problem).toContain("routine.yml/dispatches");
  });
});

describe("進めた候補の、リリースPRの本文", () => {
  const body = candidateBody({
    version: "0.14.0",
    previous: "0.13.0",
    sha: "a".repeat(40),
    source: "a".repeat(40),
    release: "9".repeat(40),
    count: 30,
    summary: "説明。",
    merged: false,
    session: "session_x",
    url: "https://example.com",
  });

  it("候補のコミットと件数だけを直し、後から書いた所は残す", () => {
    const next = advancedBody(`${body}\n後から書いた行\n`, {
      source: "b".repeat(40),
      sha: "c".repeat(40),
      count: 34,
    });
    expect(next).toContain(`公開するコミット**：\`${"c".repeat(40)}\``);
    expect(next).toContain("PR 34件");
    expect(next).toContain("main の `bbbbbbb` から");
    expect(next).toContain("公開中の画面は版 0.13.0（`release` の `9999999`）");
    expect(next).toContain("後から書いた行");
    expect(next).not.toContain("aaaaaaa");
  });

  it("直す行が無い本文は、書き換えずに止める", () => {
    expect(() =>
      advancedBody("別の本文", { source: "b", sha: "c", count: 1 }),
    ).toThrow("直す行がありません");
  });
});
