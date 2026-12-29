import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  nextFeatureProblems,
  path,
  priorityProblems,
  releasesPage,
} from "./check-feature-priority.mjs";

const head = `| 順位 | 要件 | 内容 | 法令 | 広さ | 人数 | 重さ | 頻度 | 手間 | 選ばれる理由 | 合計 | 出した会社や視点 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |`;
const ranking = (...rows) => `### 候補の順位\n\n${head}\n${rows.join("\n")}\n`;
const first = "| 1 | 新-1 | 甲 | 3 | 1 | 1 | 1 | 1 | 1 | 1 | 20 | - |";
const second = "| 2 | 新-2 | 乙 | 2 | 2 | 1 | 1 | 1 | 1 | 1 | 20 | - |";

describe("機能の優先順位の表", () => {
  it("今の文書は、点の足し算、順位、番号が合っている", () => {
    expect(priorityProblems(readFileSync(path, "utf8"))).toEqual([]);
  });

  it("合計が軸の点と重みの計算と違えば知らせる", () => {
    expect(
      priorityProblems(ranking(first.replace("| 20 |", "| 21 |"), second)),
    ).toEqual([
      expect.stringContaining(
        "新-1：合計が21ですが、軸の点から計算すると20です",
      ),
    ]);
  });

  it("#363、#373 同点の時の決まり（法令、広さ、人数、要望の数、手間の順）と並びが違えば知らせる", () => {
    const swapped = ranking(
      second.replace("| 2 |", "| 1 |"),
      first.replace("| 1 |", "| 2 |"),
    );
    expect(priorityProblems(ranking(first, second))).toEqual([]);
    expect(priorityProblems(swapped)).toEqual([
      expect.stringContaining("次の行の 新-1 が先です"),
    ]);
  });

  it("順位の数字が上からの順と違えば知らせる", () => {
    expect(
      priorityProblems(ranking(first, second.replace("| 2 |", "| 3 |"))),
    ).toEqual([
      expect.stringContaining("新-2：順位が3ですが、上から2番目です"),
    ]);
  });

  it("#541 新しい候補を足す節の小見出しの下の表でも、別の候補に使った番号を使うと知らせる", () => {
    const row = (name) =>
      `| 新-72 | ${name} | 3 | 1 | 1 | 1 | 1 | 1 | 1 | 20 | - |`;
    const table = (name) =>
      `${head.replaceAll("| 順位 ", "").replace("\n| --- ", "\n")}\n${row(name)}\n`;
    expect(
      priorityProblems(
        `### 0.8.0 の後に足した候補\n\n${table("甲")}\n## PURE の後に足した候補\n\n### 点数\n\n${table("乙")}`,
      ),
    ).toEqual([
      expect.stringContaining(
        "番号が「0.8.0 の後に足した候補」の「甲」に使われています",
      ),
    ]);
  });
});

describe("リリース情報のページの「次に入るかもしれない機能」", () => {
  const page = (item) =>
    `<h2 id="next-heading">次に入るかもしれない機能</h2><ul>${item}</ul><ul><li>別の一覧</li></ul>`;
  const table = (state) =>
    `### 候補の順位\n\n| 順位 | 要件 | 内容 | 合計 | 状態 |\n| --- | --- | --- | --- | --- |\n| 1 | 新-1 | 残業の一覧を出す | 20 | ${state} |\n`;

  it("今のページは、候補の表と合っている", () => {
    expect(
      nextFeatureProblems(
        readFileSync(releasesPage, "utf8"),
        readFileSync(path, "utf8"),
      ),
    ).toEqual([]);
  });

  it("#478 作った機能が残っていれば知らせる", () => {
    const item = '<li data-candidate="新-1">\n  残業の一覧を\n  出す</li>';
    expect(nextFeatureProblems(page(item), table("未着手"))).toEqual([]);
    expect(nextFeatureProblems(page(item), table("作った（#1）"))).toEqual([
      expect.stringContaining("新-1 の状態は「作った（#1）」なので外す"),
    ]);
    for (const state of [
      "済み（#1）",
      "回数の知らせで対応（F-10）",
      "作らない",
    ])
      expect(nextFeatureProblems(page(item), table(state))).toHaveLength(1);
  });

  it("番号が無い、表に無い、文が違う、一覧が無い時に知らせる", () => {
    const problemsOf = (item) =>
      nextFeatureProblems(page(item), table("未着手"));
    expect(problemsOf("<li>残業の一覧を出す</li>")).toEqual([
      expect.stringContaining("候補の番号（data-candidate）が無い"),
    ]);
    expect(problemsOf('<li data-candidate="新-9">残業</li>')).toEqual([
      expect.stringContaining(
        "新-9 は docs/requirements/feature-priority.md に無い",
      ),
    ]);
    expect(problemsOf('<li data-candidate="新-1">残業</li>')).toEqual([
      expect.stringContaining("新-1 の内容と文が違う"),
    ]);
    expect(nextFeatureProblems("<main></main>", table("未着手"))).toHaveLength(
      1,
    );
  });
});
