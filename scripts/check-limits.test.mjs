import { limitProblemsOf } from "./check-limits.mjs";

const requirements = [
  "| ID | 要件 | 役割 | 範囲 | 法令 |",
  "| D-07 | 多段の承認 | 上長 | 済み | なし |",
  "| D-08 | メールの通知 | ユーザー | 後 | なし |",
].join("\n");

describe("limitProblemsOf", () => {
  it("D-048 作り終えた要件を、できないことに書いたままなら知らせる", () => {
    const html =
      '<li class="limit-item" data-requirements="D-08">メール</li><li class="limit-item" data-requirements="D-07">多段</li>';
    expect(limitProblemsOf(html, requirements)).toEqual([
      "2番目の項目の D-07 は作り終えています。できないことから外してください",
    ]);
  });

  it("D-048 要件の番号の無い項目と、一覧に無い番号を知らせる", () => {
    const html =
      '<li class="limit-item">何か</li><li class="limit-item" data-requirements="Z-99">何か</li>';
    expect(limitProblemsOf(html, requirements)).toEqual([
      "1番目の項目に、data-requirements（要件の番号）がありません",
      "2番目の項目の Z-99 は、要件の一覧にありません",
    ]);
  });

  it("D-048 まだ作っていない要件だけなら、何も知らせない", () => {
    const html = '<li class="limit-item" data-requirements="D-08">メール</li>';
    expect(limitProblemsOf(html, requirements)).toEqual([]);
  });
});
