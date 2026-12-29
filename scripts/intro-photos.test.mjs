import { describe, expect, it } from "vitest";
import { missedPhotos, parseResults, summaryOf } from "./intro-photos.mjs";

const results = parseResults(
  "timesheet\t0.0\t同じ\napproval\t3.7\t違う\nclosing\t0.2\t違う\n",
);

describe("紹介ページの写真の撮り直し", () => {
  it("違う写真だけを差し替えの対象にする", () => {
    expect(results.filter((r) => r.stale).map((r) => r.name)).toEqual([
      "approval",
      "closing",
    ]);
  });

  it("載せてあるのに撮らなかった写真を挙げる", () => {
    expect(
      missedPhotos(["approval", "timesheet", "overtime"], results),
    ).toEqual(["overtime"]);
  });

  it("要約に、見て確かめる写真を出す", () => {
    const text = summaryOf(results);
    expect(text).toContain("3枚のうち、2枚を差し替えた");
    expect(text).toContain(
      "| approval.webp | 3.7% | 差し替えた。見て確かめる |",
    );
  });
});
