import {
  allCriteria,
  designedCriteria,
  missingTests,
} from "./check-compliance-tests.mjs";

const matrix = [
  "| ID | 条項 | 求めること | 要件 | 受け入れ基準 | 対応 | 確認日 | 出典 |",
  "| L-01 | 第32条 | 週40時間 | C-01 | AC-C01、AC-C05 | 設計で対応。説明 | 2026-12-13 | S-01 |",
  "| L-02 | 第41条 | 管理監督者 | - | AC-X01 | 後に回す | 2026-12-13 | S-01 |",
].join("\n");

describe("designedCriteria", () => {
  it("設計で対応の行だけ、受け入れ基準の番号を取り出す", () => {
    expect(designedCriteria(matrix)).toEqual([
      { id: "L-01", criteria: ["AC-C01", "AC-C05"] },
    ]);
  });
});

describe("missingTests", () => {
  it("テストが無く、理由も無い基準だけを返す", () => {
    const rows = designedCriteria(matrix);
    expect(missingTests(rows, new Set(["AC-C01"]), new Map())).toEqual([
      "L-01 AC-C05",
    ]);
    expect(
      missingTests(rows, new Set(["AC-C01"]), new Map([["AC-C05", "理由"]])),
    ).toEqual([]);
  });
});

describe("allCriteria", () => {
  it("受け入れ基準の表の番号を取り出す", () => {
    expect(
      allCriteria("| AC-A01 | 条件 | 結果 | A-10 |\n| ID | 条件 |"),
    ).toEqual(["AC-A01"]);
  });
});
