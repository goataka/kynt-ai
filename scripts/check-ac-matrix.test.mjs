import { describe, expect, it } from "vitest";
import { criteriaIn, missingCriteria } from "./check-ac-matrix.mjs";

const criteria = [
  "| ID | 条件 | 期待する結果 | 要件 |",
  "| --- | --- | --- | --- |",
  "| AC-A01 | 何か | 何か | A-10 |",
  "| AC-A14 | 何か | 何か | A-10 |",
  "| AC-Z01 | 何か | 何か | Z-01 |",
].join("\n");

const matrix = (acs) =>
  [
    "| ID | 条項 | 求めること | 要件 | 受け入れ基準 | 対応 | 確認日 | 出典 |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
    `| L-61 | 第24条 | 全額 | A-10 | ${acs} | 設計で対応 | 2026-12-24 | 出典 |`,
  ].join("\n");

describe("受け入れ基準と対応表の確かめ（RT-17）", () => {
  it("範囲の書き方を開く", () => {
    expect([...criteriaIn("AC-A01 から AC-A03、AC-B10")]).toEqual([
      "AC-A01",
      "AC-A02",
      "AC-A03",
      "AC-B10",
    ]);
  });

  it("要件が対応表の行にある基準が、その行に無いと落ちる（D-054 の AC-A14）", () => {
    expect(missingCriteria(criteria, matrix("AC-A01"), new Set())).toEqual([
      "AC-A14（要件 A-10）が、対応表の L-61 の受け入れ基準に載っていません",
    ]);
  });

  it("行に載っていれば通り、要件が対応表に無い基準は見ない", () => {
    expect(
      missingCriteria(criteria, matrix("AC-A01、AC-A14"), new Set()),
    ).toEqual([]);
  });

  it("要件の欄のユースケースの番号（UC-10）を、要件の C-10 と取り違えない", () => {
    const withUseCase = "| AC-Z02 | 何か | 何か | Z-01、UC-10 |";
    const row = matrix("AC-A01").replace("| A-10 |", "| C-10 |");
    expect(missingCriteria(withUseCase, row, new Set())).toEqual([]);
  });

  it("確かめを入れた時の例外の基準は見ない", () => {
    expect(
      missingCriteria(criteria, matrix("AC-A01"), new Set(["AC-A14"])),
    ).toEqual([]);
  });
});
