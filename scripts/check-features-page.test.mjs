import { describe, expect, it } from "vitest";
import {
  mustListOf,
  problemsOf,
  requirementsOf,
  testedRequirementsOf,
} from "./check-features-page.mjs";

const markdown = [
  "| ID | 要件 | 役割 | 範囲 | 法令 |",
  "| A-01 | 打刻 | ユーザー | 年末 | 確認済み |",
  "| B-10 | シフトのCSV | 人事 | 候補 | なし |",
  "| E-06 | 時間単位の年休 | 人事 | 済み | 確認済み |",
  "| K-01 | 性能 | 情シス | 年末 | なし |",
].join("\n");

describe("機能一覧のページの確かめ", () => {
  it("作った機能の分野の要件だけを、載せる要件にする", () => {
    const requirements = requirementsOf(markdown);
    expect(requirements).toHaveLength(4);
    expect(mustListOf(requirements)).toEqual(["A-01", "E-06"]);
  });

  it("範囲が「候補」のまま作った機能も、テストのある受け入れ基準が付いていれば載せる要件にする", () => {
    const criteria = [
      "| AC-B30 | シフトのCSV | 読み込める | B-10 |",
      "| AC-B31 | まだ作っていない | 何も | B-10 |",
    ].join("\n");
    const tested = testedRequirementsOf(criteria, new Set(["AC-B30"]));
    expect([...tested]).toEqual(["B-10"]);
    expect(mustListOf(requirementsOf(markdown), tested)).toEqual([
      "A-01",
      "B-10",
      "E-06",
    ]);
    expect(
      mustListOf(
        requirementsOf(markdown),
        testedRequirementsOf(criteria, new Set()),
      ),
    ).toEqual(["A-01", "E-06"]);
  });

  it("載せ漏れ、知らない番号、いない人、トップからのリンクの無さを返す", () => {
    const page = [
      '<li data-requirements="A-01 Z-99">',
      '<p class="feature-try">試すなら：E004 と E999 の「打刻」</p>',
    ].join("\n");
    expect(
      problemsOf({
        page,
        requirements: requirementsOf(markdown),
        employeeIds: ["E004"],
        topPage: '<a href="about/releases/">',
      }),
    ).toEqual([
      "機能一覧の Z-99 が、業務要件の一覧に無い",
      "作った機能 E-06 が、機能一覧に無い",
      "「試すなら」の E999 が、試しのデータにいない",
      "トップページから機能一覧のページへのリンクが無い",
    ]);
  });

  it("漏れが無ければ空を返す", () => {
    const page = '<li data-requirements="A-01 E-06">';
    expect(
      problemsOf({
        page,
        requirements: requirementsOf(markdown),
        employeeIds: [],
        topPage: '<a href="about/features/">',
      }),
    ).toEqual([]);
  });

  it("D-066 まだ作っていない要件を載せた項目と、テストのある受け入れ基準が無い項目を返す", () => {
    const page = [
      '<li data-requirements="A-01 B-10">',
      "<h3>打刻とシフトのCSV</h3>",
      '<li data-requirements="E-06">',
      "<h3>時間単位の年休</h3>",
    ].join("\n");
    expect(
      problemsOf({
        page,
        requirements: requirementsOf(markdown),
        employeeIds: [],
        topPage: '<a href="about/features/">',
        testedRequirements: new Set(["A-01"]),
      }),
    ).toEqual([
      "機能一覧の B-10 は、まだ作っていない（範囲が「候補」で、テストのある受け入れ基準も無い）",
      "機能一覧の「時間単位の年休」（E-06）に、テストのある受け入れ基準が無い",
    ]);
  });
});
