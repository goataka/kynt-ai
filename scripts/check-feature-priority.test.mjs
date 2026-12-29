import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { path, priorityProblems } from "./check-feature-priority.mjs";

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
