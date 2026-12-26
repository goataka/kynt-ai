import { describe, expect, it } from "vitest";
import { criteriaWithoutE2e, phoneCriteria } from "./check-phone-criteria.mjs";

const criteria = [
  "| ID | 条件 | 期待する結果 | 要件 |",
  "| --- | --- | --- | --- |",
  "| AC-K84 | スマートフォンの幅で勤務表を開く | 年を隠す | K-03 |",
  "| AC-K90 | シフトの表を開く | スマートフォンの幅で勤務パターンの欄を広く取る | K-03 |",
  "| AC-K91 | パソコンで開く | 何か | K-03 |",
].join("\n");

describe("スマートフォンの幅の受け入れ基準と e2e（D-077）", () => {
  it("条件か期待する結果にスマートフォンとある基準だけを拾う", () => {
    expect(phoneCriteria(criteria)).toEqual(["AC-K84", "AC-K90"]);
  });

  it("e2e に番号が無い基準を挙げ、ある基準は挙げない", () => {
    const e2e = ['test("AC-K84 スマートフォンの幅で…", async () => {});'];
    expect(criteriaWithoutE2e(["AC-K84", "AC-K90"], e2e)).toEqual(["AC-K90"]);
  });

  it("番号の続きが数字の時は同じ基準と見なさない", () => {
    expect(criteriaWithoutE2e(["AC-K9"], ['test("AC-K90 …")'])).toEqual([
      "AC-K9",
    ]);
  });
});
