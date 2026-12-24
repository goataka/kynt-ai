import { reviewsOn } from "./count-reviews.mjs";

const review = (submitted_at, result, author_association = "COLLABORATOR") => ({
  submitted_at,
  author_association,
  body: `## レビューの記録\n- 役割：レビュー\n- 結果：${result}\n`,
});

describe("日次レポートのレビューの回数", () => {
  it("日本時間の日付で分け、結果を返す", () => {
    const reviews = [
      review("2026-12-15T14:59:00Z", "問題なし"),
      review("2026-12-15T15:00:00Z", "直してほしい"),
      review("2026-12-16T14:00:00Z", "問題なし"),
      { submitted_at: "2026-12-16T01:00:00Z", body: "コメント" },
      review("2026-12-16T02:00:00Z", "問題なし", "NONE"),
    ];
    expect(reviewsOn("2026-12-16", reviews)).toEqual([
      "直してほしい",
      "問題なし",
    ]);
  });
});
