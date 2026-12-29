import { describe, expect, it } from "vitest";
import {
  CLEAR,
  FAILED,
  UNKNOWN,
  acceptanceResult,
  auditFor,
  auditResult,
  checkRunResult,
  complianceResult,
  pullsResult,
  report,
  reviewResult,
  schemaResult,
  securityResult,
} from "./release-criteria.mjs";

describe("checkRunResult", () => {
  const run = (name, conclusion, started_at = "2026-12-24T10:00:00Z") => ({
    name,
    status: "completed",
    conclusion,
    started_at,
    html_url: "u",
  });

  it("公開の基準 最新の実行で決め、成功ならクリア、失敗なら未達", () => {
    expect(
      checkRunResult(
        [
          run("check", "failure"),
          run("check", "success", "2026-12-24T11:00:00Z"),
        ],
        "check",
      )[0],
    ).toBe(CLEAR);
    expect(checkRunResult([run("e2e", "failure")], "e2e")[0]).toBe(FAILED);
  });

  it("D-081 飛ばされた実行が後に始まっていても、中身を確かめた最新の実行で決める", () => {
    const later = "2026-12-24T11:00:00Z";
    const name = "PRの記録";
    const result = (...runs) => checkRunResult(runs, name)[0];
    expect(result(run(name, "success"), run(name, "skipped", later))).toBe(
      CLEAR,
    );
    // 落ちた実行と動いている実行は、飛ばされた実行で隠さない
    expect(result(run(name, "failure"), run(name, "skipped", later))).toBe(
      FAILED,
    );
    expect(
      result(
        run(name, "success"),
        { name, status: "in_progress", conclusion: null, started_at: later },
        run(name, "skipped", "2026-12-24T12:00:00Z"),
      ),
    ).toBe(UNKNOWN);
    // 飛ばされた実行しか無い時は、クリアにしない
    expect(result(run(name, "skipped"))).toBe(FAILED);
  });

  it("公開の基準 実行が無い、終わっていない時は確かめられない", () => {
    expect(checkRunResult([], "check")[0]).toBe(UNKNOWN);
    expect(
      checkRunResult([{ name: "check", status: "in_progress" }], "check")[0],
    ).toBe(UNKNOWN);
  });
});

describe("auditResult と schemaResult", () => {
  it("公開の基準 依存の脆弱性は check の段の結果で決め、段が無い時はクリアにしない", () => {
    const job = (conclusion) => ({
      steps: [
        { name: "依存の脆弱性を確かめる", status: "completed", conclusion },
      ],
    });
    expect(auditResult(job("success"))[0]).toBe(CLEAR);
    expect(auditResult(job("failure"))[0]).toBe(FAILED);
    expect(auditResult({ steps: [] })[0]).toBe(UNKNOWN);
    expect(auditResult(undefined)[0]).toBe(UNKNOWN);
  });

  it("公開の基準 保存の形の版が変わった時は、移し替えを確かめるまでクリアにしない", () => {
    const v = (n) => `export const schemaVersion = ${n};`;
    expect(schemaResult(v(3), v(3))[0]).toBe(CLEAR);
    expect(schemaResult(v(3), v(4))[0]).toBe(UNKNOWN);
    expect(schemaResult("", v(4))[0]).toBe(UNKNOWN);
  });
});

describe("acceptanceResult", () => {
  const criteriaText = [
    "| ID | 場面 | 結果 | 要件 |",
    "| AC-A01 | 打刻 | 残る | A-01 |",
    "| AC-B01 | 読み込み | 入る | B-10 |",
  ].join("\n");
  const matrixText = "| L-01 | 打刻 | AC-A01 |";
  const statusOf = (tested, exemptions = new Map(), text = criteriaText) =>
    acceptanceResult({
      criteriaText: text,
      matrixText,
      exemptions,
      tested: new Set(tested),
    });

  it("公開の基準 テストの無い受け入れ基準があれば未達。理由を書いて除外した基準だけは問わない", () => {
    expect(statusOf(["AC-A01", "AC-B01"])[0]).toBe(CLEAR);
    expect(statusOf(["AC-A01"], new Map([["AC-B01", "未着手"]]))[0]).toBe(
      CLEAR,
    );
    const [status, evidence] = statusOf(["AC-B01"]);
    expect(status).toBe(FAILED);
    expect(evidence).toContain("AC-A01");
    expect(evidence).not.toContain("AC-B01");
  });

  it("公開の基準 「要件」の欄にユースケースの番号や2つ以上の要件があっても、テストが無ければ未達", () => {
    for (const requirement of ["A-01、UC-08", "B-10、A-01", "UC-08", ""])
      expect(
        statusOf([], new Map(), `| AC-A01 | 打刻 | 残る | ${requirement} |`)[0],
      ).toBe(FAILED);
  });
});

describe("pullsResult", () => {
  it("公開の基準 PRの記録が1件でも失敗なら未達、無ければ確かめられない", () => {
    expect(pullsResult([[1, CLEAR, ""]])[0]).toBe(CLEAR);
    expect(
      pullsResult([
        [1, CLEAR, ""],
        [2, FAILED, ""],
      ]),
    ).toEqual([FAILED, "PRの記録が成功していない：#2"]);
    expect(pullsResult([[1, UNKNOWN, ""]])[0]).toBe(UNKNOWN);
    expect(pullsResult([])[0]).toBe(UNKNOWN);
  });
});

describe("監査の記録", () => {
  const compliance = (rows) =>
    `- 対象の版：abc1234（候補）\n\n| ID | 結果 | 見つけたこと | Issue |\n| --- | --- | --- | --- |\n${rows}`;

  it("公開の基準 対象の版がリリース候補の先頭の記録を選ぶ", () => {
    const files = [
      ["2026-12-20.md", "- 対象の版：0000000"],
      ["2026-12-24.md", compliance("")],
    ];
    expect(auditFor(files, "abc1234ffff")?.[0]).toBe("2026-12-24.md");
    expect(auditFor(files, "1111111")).toBeUndefined();
  });

  it("公開の基準 法令は満たさない行が0件ならクリア", () => {
    expect(
      complianceResult(["a.md", compliance("| L-01 | 満たす | x | |")])[0],
    ).toBe(CLEAR);
    expect(
      complianceResult(["a.md", compliance("| L-01 | 満たさない | x | |")])[0],
    ).toBe(FAILED);
    expect(complianceResult(undefined)[0]).toBe(UNKNOWN);
  });

  it("公開の基準 セキュリティは全項目を満たす時だけクリアで、確かめられない項目があればクリアにしない", () => {
    const sec = (rows) => ["a.md", compliance(rows)];
    expect(securityResult(sec("| SEC-01 | 満たす | x | |"))[0]).toBe(CLEAR);
    expect(
      securityResult(
        sec("| SEC-01 | 満たす | x | |\n| SEC-08 | 確かめられない | x | |"),
      ),
    ).toEqual([UNKNOWN, "確かめられない項目：SEC-08（a.md）"]);
    expect(securityResult(sec("| SEC-02 | 満たさない | x | |"))[0]).toBe(
      FAILED,
    );
    expect(securityResult(sec(""))[0]).toBe(UNKNOWN);
  });
});

describe("reviewResult", () => {
  const review = (
    sha,
    session,
    result,
    author_association = "COLLABORATOR",
    state = "COMMENTED",
  ) => ({
    author_association,
    state,
    body: `## レビューの記録\n- レビューしたセッション：${session}\n- 見たコミット：${sha}\n- 結果：${result}`,
  });

  it("公開の基準 先頭のコミットを見た、別のセッションの最新のレビューで決める", () => {
    const opts = { headSha: "abc1234ffff", author: "me" };
    expect(
      reviewResult([review("abc1234", "other", "問題なし")], opts)[0],
    ).toBe(CLEAR);
    expect(
      reviewResult(
        [
          review("abc1234", "other", "問題なし"),
          review("abc1234", "other", "直してほしい"),
        ],
        opts,
      )[0],
    ).toBe(FAILED);
  });

  it("D-063 公開の基準 共同作業者でない人のレビューと、取り消されたレビューは数えない", () => {
    const opts = { headSha: "abc1234ffff", author: "me" };
    expect(
      reviewResult([review("abc1234", "other", "問題なし", "NONE")], opts)[0],
    ).toBe(UNKNOWN);
    expect(
      reviewResult(
        [review("abc1234", "other", "問題なし", "CONTRIBUTOR")],
        opts,
      )[0],
    ).toBe(UNKNOWN);
    expect(
      reviewResult(
        [review("abc1234", "other", "問題なし", "COLLABORATOR", "DISMISSED")],
        opts,
      )[0],
    ).toBe(UNKNOWN);
    expect(
      reviewResult(
        [
          review("abc1234", "other", "直してほしい"),
          review("abc1234", "other", "問題なし", "NONE"),
        ],
        opts,
      )[0],
    ).toBe(FAILED);
  });

  it("公開の基準 前のコミットのレビューと、作ったセッションのレビューは数えない", () => {
    const opts = { headSha: "abc1234ffff", author: "me" };
    expect(
      reviewResult([review("0000000", "other", "問題なし")], opts)[0],
    ).toBe(UNKNOWN);
    expect(reviewResult([review("abc1234", "me", "問題なし")], opts)[0]).toBe(
      UNKNOWN,
    );
  });
});

describe("report", () => {
  it("公開の基準 14項目を並べ、機械で判定した項目のクリアの数を出す", () => {
    const text = report({
      version: "0.9.0",
      pr: "1",
      headSha: "abc1234ffff",
      results: { 1: [CLEAR, "a"], 2: [FAILED, "b|c"], 10: [UNKNOWN, "d"] },
    });
    expect(text.split("\n").filter((l) => /^\| \d+ \|/.test(l))).toHaveLength(
      14,
    );
    expect(text).toContain("| 2 | 画面の自動確認 | 未達 | b／c |");
    expect(text).toContain("| 11 | 重い不具合 | AIが確かめる |");
    expect(text).toContain("機械で判定した11項目中1項目クリア");
  });
});
