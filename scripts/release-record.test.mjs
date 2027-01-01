import { describe, expect, it } from "vitest";
import { leftoverProblems } from "./check-release-info.mjs";
import { candidateBody, editionSummary } from "./release-candidate.mjs";
import {
  criteriaOf,
  fillCriteria,
  fillDoneTimes,
  fillHeader,
  matrixChanges,
  pickSecurityRun,
  refreshCriteria,
  securityDraft,
  staleCandidateProblems,
} from "./release-record.mjs";

const report =
  "| 番号 | 基準 | 結果 | 根拠 |\n| --- | --- | --- | --- |\n| 1 | 単体テストと lint | クリア | check が成功 |\n| 11 | 重い不具合 | AIが書く | 判断書 |\n| 13 | レビュー役の確認 | 未達 | 無い |\n";
const table = (no, how, rest) =>
  `| ${no} | 名前 | 満たすこと | ${how} |${rest}`;

describe("候補の Security check の実行", () => {
  const run = (head_sha, run_number, conclusion, status = "completed") => ({
    head_sha,
    run_number,
    conclusion,
    status,
  });

  it("候補の実行が失敗でも、前の版の成功した実行ではなく、候補の実行を選ぶ", () => {
    const picked = pickSecurityRun(
      [run("old", 9, "success"), run("head", 8, "failure")],
      "head",
    );
    expect(picked).toMatchObject({ run_number: 8, conclusion: "failure" });
  });

  it("動かし直した時は、終わった中でいちばん新しい実行を選ぶ", () => {
    const picked = pickSecurityRun(
      [
        run("head", 8, "failure"),
        run("head", 9, "success"),
        run("head", 10, null, "in_progress"),
      ],
      "head",
    );
    expect(picked.run_number).toBe(9);
  });

  it("候補の実行が無い時は、下書きを作らずに止まる", () => {
    expect(() => pickSecurityRun([run("old", 9, "success")], "head")).toThrow(
      "Security check が、まだ終わっていません",
    );
  });
});

describe("リリースの記録の下書き", () => {
  it("済んだ日時は、書き終えた手順にだけ入れ、もう入っている時刻は変えない", () => {
    const row = (id, at, result) =>
      `| ${id} | 名前 | 済み | ${at} | 役 | ${result} | 根拠 |`;
    const text = [
      row("RP-01", "2026-12-29 22:44", "凍結した"),
      row("RP-07", "（書く）", "見た"),
      row("RP-08", "（書く）", "結果：（書く）"),
      "| RP-13 | レビュー役の確認 | まだ | | レビュー | | |",
    ].join("\n");
    expect(fillDoneTimes(text, "2026-12-29 23:00").split("\n")).toEqual([
      row("RP-01", "2026-12-29 22:44", "凍結した"),
      row("RP-07", "2026-12-29 23:00", "見た"),
      row("RP-08", "（書く）", "結果：（書く）"),
      "| RP-13 | レビュー役の確認 | まだ | | レビュー | | |",
    ]);
  });

  const results = criteriaOf(report);

  it("機械の項目は結果をそのまま写し、AIの項目は書く所を残す", () => {
    const text = [
      table(1, "機械", " | |"),
      table(11, "AI", " | |"),
      table(13, "機械", " | |"),
      table(5, "機械", " | |"),
    ].join("\n");
    expect(fillCriteria(text, results).split("\n")).toEqual([
      table(1, "機械", " クリア | check が成功 |"),
      table(11, "AI", " （書く） | （書く） |"),
      table(13, "機械", " 未達 | 無い |"),
      table(5, "機械", " 確かめられない | （書く） |"),
    ]);
  });

  it("取り直す時は、機械の項目だけを替え、AIの書いた結果は変えない", () => {
    const text = [
      table(1, "機械", " 確かめられない | 前 |"),
      table(11, "AI", " クリア | 読んだ |"),
    ].join("\n");
    expect(refreshCriteria(text, results).split("\n")).toEqual([
      table(1, "機械", " クリア | check が成功 |"),
      table(11, "AI", " クリア | 読んだ |"),
    ]);
  });

  it("対応表の、増えた行、増えた基準、文の変わった行を分ける", () => {
    const before =
      "| L-01 | 文 | AC-A01 |\n| L-02 | 文 | AC-A02 |\n| L-03 | 文 | AC-A03 |\n";
    const after =
      "| L-01 | 文 | AC-A01、AC-A09 |\n| L-02 | 直した文 | AC-A02 |\n| L-03 | 文 | AC-A03 |\n| L-04 | 新 | AC-A04 |\n";
    expect(matrixChanges(before, after)).toEqual([
      { id: "L-01", kind: "基準が増えた行", added: ["AC-A09"] },
      { id: "L-02", kind: "文が変わった行", added: [] },
      { id: "L-04", kind: "増えた行", added: ["AC-A04"] },
    ]);
  });

  it("セキュリティは、機械で確かめられない項目を「満たす」にしない", () => {
    const text = securityDraft({
      date: "d",
      version: "v",
      sha: "s",
      run: "r",
      items: ["SEC-01", "SEC-02", "SEC-09", "SEC-10", "SEC-11", "SEC-12"],
      table:
        "| SEC-01 | 満たす | x | |\n| SEC-02 | 満たさない | y | |\n| SEC-09 | 確かめられない | z | |\n",
    });
    expect(text).toContain("| SEC-02 | 満たさない | y | |");
    // ログから読めなかった項目も、行を消さずに書く所を残す
    for (const id of ["SEC-09", "SEC-10", "SEC-11"])
      expect(text).toContain(`| ${id} | （書く） | （書く） | |`);
    // 画面で試す項目は、どの候補で試したかを残す
    expect(text).toContain(
      "| SEC-12 | （書く） | 候補の s を組み立てた画面で試した：（書く）。確かめた時刻：始め （書く）、終わり （書く） | |",
    );
  });

  it("候補を進めた後に、前の候補のまま残っている所を見つける", () => {
    const texts = (sha) => ({
      record: `- **リリース候補**：\`rc/1.0.0\`、先頭のSHA \`${sha}00\`\n| RP-07 | 受け入れの確認 | 済み | クリア。候補の ${sha} の画面を見て確かめたこと：崩れが無い |`,
      decision: `- **公開する版**：\`${sha}\``,
      security: `| SEC-12 | 満たす | 候補の ${sha} を組み立てた画面で試した | |`,
    });
    expect(staleCandidateProblems(texts("new1234"), "new1234")).toEqual([]);
    expect(staleCandidateProblems(texts("old1234"), "new1234")).toHaveLength(4);
    // 前の候補で試したと書いた文は、試し直すまで止める
    expect(
      staleCandidateProblems(
        { ...texts("new1234"), security: texts("old1234").security },
        "new1234",
      ),
    ).toEqual([expect.stringContaining("SEC-12")]);
    // 前の候補の画面を見たと書いた文も同じ
    expect(
      staleCandidateProblems(
        {
          ...texts("new1234"),
          record: texts("new1234").record.replace(
            "候補の new1234",
            "候補の old1234",
          ),
        },
        "new1234",
      ),
    ).toEqual([expect.stringContaining("RP-07")]);
  });

  it("ひな形に無い欄と、残った「（書く）」で止まる", () => {
    expect(fillHeader("- **版**：x\n", { 版: "$& 1" })).toBe(
      "- **版**：$& 1\n",
    );
    expect(() => fillHeader("", { 版: "1" })).toThrow("版");
    expect(
      leftoverProblems([
        ["a.md", "（書く）と（書く）"],
        ["b.md", ""],
      ]),
    ).toEqual([
      "a.md: 「（書く）」が 2か所残っています。読んで決めたことに書き換えてください",
    ]);
  });
});

describe("リリース候補のPRの本文", () => {
  it("版の説明をページから取り、必要な手順の行とセッションを入れる", () => {
    const page =
      '<div data-release="第11版"><dd>\n  一つ目の\n  文です。\n</dd></div><div data-release="第10版"><dd>前</dd></div>';
    const summary = editionSummary(page, "0.11.0");
    expect(summary).toBe("一つ目の文です。");
    expect(() => editionSummary(page, "0.12.0")).toThrow("この版の説明");
    const body = candidateBody({
      version: "0.11.0",
      previous: "0.10.0",
      sha: "a".repeat(40),
      source: "b".repeat(40),
      release: "c".repeat(40),
      count: 3,
      summary,
      merged: false,
      session: "session_x",
      url: "https://github.com/goataka/kynt-ai",
    });
    expect(body).toContain("- [x] リリース");
    expect(body).toMatch(/- \[x\] S6 .*\n- \[x\] S11 /);
    expect(body).toContain("作ったセッション：session_x");
    expect(body).not.toContain("取り込みました");
  });
});
