import { describe, expect, it } from "vitest";
import {
  readyProblems,
  removedScreenTexts,
  photoNotices,
} from "./check-review-ready.mjs";

const run = (name, conclusion, status = "completed") => ({
  name,
  conclusion,
  status,
  started_at: "1",
});
const passing = ["check", "e2e", "gitleaks"].map((name) =>
  run(name, "success"),
);

describe("レビューを頼める状態か", () => {
  it("必ず要る確かめが通り、main と重なっていなければ、直すことは無い。下書きの間に飛ばされる「PRの記録」は問わない", () => {
    expect(
      readyProblems({
        checkRuns: [...passing, run("PRの記録", "skipped")],
        mergeable: true,
      }),
    ).toEqual([]);
  });

  it("確かめが落ちた時、まだ終わっていない時、main と重なっている時は、頼む前に止める", () => {
    expect(
      readyProblems({
        checkRuns: [
          run("check", "failure"),
          run("e2e", null, "in_progress"),
          run("gitleaks", "success"),
        ],
        mergeable: false,
      }),
    ).toEqual([
      "check：最新の実行が failure です",
      "e2e：まだ終わっていません（in_progress）",
      "main と重なっています。取り込んでから頼みます",
    ]);
  });

  it("main との重なりを GitHub がまだ計算中の時は、重なりが無いとは言わずに止める", () => {
    expect(readyProblems({ checkRuns: passing, mergeable: null })).toEqual([
      expect.stringContaining("まだ計算中です"),
    ]);
  });

  it("画面から無くなった文だけを出す。動かしただけの文、注釈、試験の文は出さない", () => {
    const files = [
      {
        filename: "src/ui/LeavePanel.tsx",
        patch: [
          "-        時間単位で取った分は、年5日の取得には数えません。残りは移ります。",
          "-      {/* たたんでいた理由。 */}",
          "+      <p>残りは移ります。</p>",
        ].join("\n"),
      },
      {
        filename: "src/ui/App.test.tsx",
        patch: "-    // 前の試験の文です。",
      },
    ];
    expect(removedScreenTexts(files)).toEqual([
      "時間単位で取った分は、年5日の取得には数えません。",
    ]);
  });
});

describe("紹介ページの写真の知らせ", () => {
  it("写真の知らせだけを、初めの文で出す", () => {
    expect(
      photoNotices([
        { title: "紹介ページの写真", message: "a.webp が違います。撮り直す" },
        { title: "ほか", message: "x" },
        { title: null, message: "y" },
      ]),
    ).toEqual(["a.webp が違います"]);
  });
});
