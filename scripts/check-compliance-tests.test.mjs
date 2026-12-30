import {
  allCriteria,
  designedCriteria,
  malformedCells,
  matrixRows,
  missingInTable,
  missingTests,
  staleExemptions,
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

describe("missingInTable", () => {
  it("対応表にあるのに、受け入れ基準の表に行が無い基準を見つける", () => {
    const rows = [{ id: "L-06", criteria: ["AC-C01", "AC-C31"] }];
    expect(missingInTable(rows, ["AC-C01"])).toEqual(["L-06 AC-C31"]);
    expect(missingInTable(rows, ["AC-C01", "AC-C31"])).toEqual([]);
  });

  it("「設計で対応」でない行の基準も見る", () => {
    expect(missingInTable(matrixRows(matrix), ["AC-C01", "AC-C05"])).toEqual([
      "L-02 AC-X01",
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

describe("staleExemptions", () => {
  it("試験があるのに、無くてよい一覧に残っている基準を見つける", () => {
    const exemptions = new Map([
      ["AC-C01", "古い理由"],
      ["AC-C05", "まだ作っていない"],
    ]);
    expect(staleExemptions(new Set(["AC-C01"]), exemptions)).toEqual([
      "AC-C01",
    ]);
    expect(staleExemptions(new Set(), exemptions)).toEqual([]);
  });
});

describe("allCriteria", () => {
  it("受け入れ基準の表の番号を取り出す", () => {
    expect(
      allCriteria("| AC-A01 | 条件 | 結果 | A-10 |\n| ID | 条件 |"),
    ).toEqual(["AC-A01"]);
  });
});

describe("malformedCells", () => {
  it("D-040 要件、受け入れ基準、確認日、出典の欄の形が合う行は通す", () => {
    expect(malformedCells(matrix)).toEqual([]);
    expect(
      malformedCells(
        [
          "| ID | 条項 | 求めること | 要件 | 受け入れ基準 | 対応 | 確認日 | 出典 |",
          "| L-03 | 第32条 | 計算 | C-01 から C-05 | AC-C01 ほか全計算 | 設計で対応 | 2026-12-13 | - |",
        ].join("\n"),
      ),
    ).toEqual([]);
  });

  it("D-040 列をずらして書いた行と、欄の数が違う行を見つける", () => {
    const shifted = [
      "| ID | 条項 | 求めること | 要件 | 受け入れ基準 | 対応 | 確認日 | 出典 |",
      "| L-08 | 第32条の3 | 総枠 | C-08 | AC-C13 | 設計で対応、AC-C38 | 2026-12-14 | 2026-12-23 |",
      "| L-09 | 第32条の3 | 総枠 | C-08 | AC-C13 | 設計で対応 | 2026-12-14 |",
    ].join("\n");
    expect(malformedCells(shifted)).toEqual([
      "L-08：出典の欄の形が違います（2026-12-23）",
      "L-09：欄の数が見出しと違います",
    ]);
  });

  it("3けたの番号（AC-K104）も、受け入れ基準の番号として読む", () => {
    expect(
      malformedCells(
        [
          "| ID | 項目 | 求めること | 要件 | 受け入れ基準 | 対応 | 確認日 |",
          "| --- | --- | --- | --- | --- | --- | --- |",
          "| L-08 | 総枠 | 総枠 | C-08 | AC-C13、AC-K104 | 設計で対応 | 2026-12-14 |",
        ].join("\n"),
      ),
    ).toEqual([]);
  });

  it("D-040 出典の欄の無い表では、出典を見ない", () => {
    expect(
      malformedCells(
        [
          "| ID | 項目 | 求めること | 要件 | 受け入れ基準 | 対応 | 確認日 |",
          "| L-30 | 4(1) | 記録 | A-01 | AC-K04 | 設計で対応 | 2026-12-13 |",
        ].join("\n"),
      ),
    ).toEqual([]);
  });
});
