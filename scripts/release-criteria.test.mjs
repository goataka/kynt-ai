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
  criteria,
  pullsResult,
  report,
  reviewResult,
  schemaResult,
  securityItems,
  securityResult,
  strayCommitsOf,
  verdictProblems,
  verdictRecord,
  verdictWasChecked,
  withVerdict,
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
    // チェックリストにあるのに表に無い項目は、満たしたことにしない
    const items = securityItems("| SEC-01 | a | b |\n| SEC-02 | a | b |");
    expect(securityResult(sec("| SEC-01 | 満たす | x | |"), items)).toEqual([
      UNKNOWN,
      expect.stringContaining("SEC-02"),
    ]);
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

describe("公開の判定", () => {
  const headSha = "a".repeat(40);
  const allClear = Object.fromEntries(
    criteria.filter((c) => c.how === "機械").map((c) => [c.no, [CLEAR, "x"]]),
  );
  const verdict = (change = (body) => body, extra = {}) => ({
    author_association: "COLLABORATOR",
    state: "COMMENTED",
    submitted_at: "2026-12-30T01:00:00Z",
    user: { login: "goabot" },
    body: change(`## 公開の判定
- 役割：レビュー
- レビューしたセッション：session_01Reviewer00000000000000
- 見たコミット：${headSha}
- 11 重い不具合：クリア（開いている重い不具合は無い）
- 12 検証の結果：クリア（前の版の指摘は直した）
- 14 費用：クリア（0円）
- 結果：公開してよい
`),
    ...extra,
  });
  const problemsOf = (over = {}) =>
    verdictProblems({
      results: allClear,
      reviews: [verdict()],
      headSha,
      authors: [
        [600, "session_01Maker00000000000000000"],
        [598, "session_01Maker00000000000000000"],
      ],
      owner: "goataka",
      ...over,
    });

  it("機械の項目がすべてクリアで、別のセッションの判定が「公開してよい」なら、足りないことは無い", () => {
    expect(problemsOf()).toEqual([]);
  });

  it("報告には、レビューの役の判定も入れ、14項目のすべてをクリアか未達で出す", () => {
    const shown = (reviews, results = allClear, options = {}) =>
      report({
        version: "0.11.0",
        pr: "1",
        headSha,
        results: withVerdict(results, verdictRecord(reviews, headSha), options),
      })
        .split("\n")
        .filter((l) => /^\| \d+ \|/.test(l))
        .map((l) => l.split("|")[3].trim());
    expect(shown([verdict()])).toEqual(Array(14).fill(CLEAR));
    const costly = verdict((b) =>
      b.replace("14 費用：クリア", "14 費用：未達"),
    );
    expect(shown([costly]).at(-1)).toBe(FAILED);
    // 記録が無い間は、クリアに見せない
    expect(shown([]).filter((r) => r === CLEAR)).toHaveLength(11);
    // 保存の形が変わった版は、レビューの役がクリアとした時だけクリアになる
    const changed = { ...allClear, 6: [UNKNOWN, "形が変わった"] };
    const options = { schemaChanged: true };
    expect(shown([verdict()], changed, options)[5]).toBe(UNKNOWN);
    const covered = verdict((b) => `${b.trimEnd()}\n- 6 保存の形：クリア\n`);
    expect(shown([covered], changed, options)[5]).toBe(CLEAR);
    expect(shown([covered], changed)[5]).toBe(UNKNOWN);
  });

  it("未達も「確かめられない」も公開しない", () => {
    expect(
      problemsOf({
        results: {
          ...allClear,
          2: [FAILED, "e2e の失敗"],
          9: [UNKNOWN, "記録が無い"],
        },
      }),
    ).toEqual(["2 画面の自動確認：未達", "9 法令の準拠：確かめられない"]);
    expect(problemsOf({ results: {} })).toHaveLength(11);
  });

  it("判定の記録が無い、前のコミットを見た、共同作業者でない人が書いた、取り消された時は公開しない", () => {
    expect(problemsOf({ reviews: [] })).toEqual(["「公開の判定」の記録が無い"]);
    expect(
      problemsOf({
        reviews: [verdict(undefined, { author_association: "NONE" })],
      }),
    ).toEqual(["「公開の判定」の記録が無い"]);
    expect(
      problemsOf({
        reviews: [verdict((body) => body.replace(headSha, "b".repeat(40)))],
      }),
    ).toEqual(["最新の「公開の判定」が、先頭のコミットを見ていない"]);
    expect(
      problemsOf({ reviews: [verdict(undefined, { state: "DISMISSED" })] }),
    ).toEqual(["最新の「公開の判定」が取り消されている"]);
  });

  it("レビューの役の項目のどれかがクリアでないか、結果が「公開しない」なら公開しない。後の判定で決める", () => {
    const failed = verdict(
      (body) =>
        body
          .replace("12 検証の結果：クリア", "12 検証の結果：未達")
          .replace("公開してよい", "公開しない"),
      { submitted_at: "2026-12-30T02:00:00Z" },
    );
    expect(problemsOf({ reviews: [failed, verdict()] })).toEqual([
      "12 検証の結果：判定の記録がクリアでない",
      "公開の判定の結果が「公開しない」",
    ]);
  });

  it("作った側のセッションの判定と、作ったセッションの分からないPRがある時は公開しない", () => {
    expect(
      problemsOf({
        authors: [
          [600, "session_01Maker00000000000000000"],
          [598, "session_01Reviewer00000000000000"],
        ],
      }),
    ).toEqual(["判定したセッションが、#598 を作ったセッションと同じ"]);
    expect(problemsOf({ authors: [[600, undefined]] })).toEqual([
      "作ったセッションの分からないPR：#600",
    ]);
    // 頭やリンクの形を変えても、同じ会話は同じと見る
    for (const same of [
      "cse_01Reviewer00000000000000",
      "https://claude.ai/code/session_01Reviewer00000000000000",
      "`session_01Reviewer00000000000000`（作った役）",
    ])
      expect(problemsOf({ authors: [[600, same]] })).toEqual([
        "判定したセッションが、#600 を作ったセッションと同じ",
      ]);
    // ひな形のままの文は、違う会話と見なさない
    expect(
      problemsOf({ authors: [[600, "（作ったセッションの識別子）"]] }),
    ).toEqual(["作ったセッションの分からないPR：#600"]);
  });

  const byOwner = (state, commit_id = headSha) => ({
    state,
    commit_id,
    user: { login: "goataka" },
    author_association: "OWNER",
    body: "",
  });

  it("オーナーが変更を求めている間は、ほかがそろっても公開しない。消えるのは、オーナー自身が取り消した時だけ", () => {
    const stopped = ["オーナーが変更を求めている"];
    expect(
      problemsOf({ reviews: [verdict(), byOwner("CHANGES_REQUESTED")] }),
    ).toEqual(stopped);
    const reviews = [verdict(), { ...byOwner("DISMISSED"), id: 7 }];
    const by = (actor, state = "changes_requested") => [
      { reviewId: 7, state, actor },
    ];
    expect(problemsOf({ reviews, dismissals: by("goataka") })).toEqual([]);
    // 書き込みの権限があれば取り消せるので、AIの名義で取り消しても止まったまま。記録が無い時も止める
    expect(problemsOf({ reviews, dismissals: by("goabot") })).toEqual(stopped);
    expect(problemsOf({ reviews })).toEqual(stopped);
    // push で取り消された承認は、承認でなくなるだけで、止めはしない
    expect(
      problemsOf({ reviews, dismissals: by("goabot", "approved") }),
    ).toEqual([]);
    // 承認が取り消されても、その後の変更の求めは残る
    expect(
      problemsOf({
        reviews: [...reviews, byOwner("CHANGES_REQUESTED")],
        dismissals: by("goabot", "approved"),
      }),
    ).toEqual(stopped);
  });

  it("オーナーが先頭のコミットを Approve した時だけ、足りない項目があっても通す", () => {
    expect(problemsOf({ results: {}, reviews: [byOwner("APPROVED")] })).toEqual(
      [],
    );
    expect(
      problemsOf({ reviews: [byOwner("APPROVED", "b".repeat(40))] }),
    ).toEqual(["「公開の判定」の記録が無い"]);
  });

  it("「クリア」の後に別の言葉が続く項目は、クリアに数えない", () => {
    for (const written of [
      "クリアでない（1件開いている）",
      "クリア 以外",
      "クリアとは言えない",
      "未達",
    ])
      expect(
        problemsOf({
          reviews: [
            verdict((body) =>
              body.replace(
                "11 重い不具合：クリア（開いている重い不具合は無い）",
                `11 重い不具合：${written}`,
              ),
            ),
          ],
        }),
      ).toEqual(["11 重い不具合：判定の記録がクリアでない"]);
  });

  it("後から出した判定の書き方が崩れていても、前の「公開してよい」に戻らない", () => {
    const later = { submitted_at: "2026-12-30T02:00:00Z" };
    const no = (body) => body.replace("公開してよい", "公開しない");
    const broken = [
      (body) => no(body).replace(/- 見たコミット：.*\n/, ""),
      (body) => `\n${no(body)}`,
      (body) => no(body).replace("## 公開", "### 公開"),
      (body) => `まとめ\n\n${no(body)}`,
      (body) => `${body}- 結果：公開しない\n`,
      (body) => no(body).replace("## 公開の判定", "## 判定"),
      (body) => body.replace("役割：レビュー", "役割：開発"),
      (body) => body.replace("## 公開の判定", "## 公開の判定の書き方（例）"),
      (body) => body.replace(headSha, "b".repeat(40)),
    ];
    for (const change of broken) {
      const problems = problemsOf({
        reviews: [verdict(), verdict(change, later)],
      });
      expect(problems, change.toString()).toHaveLength(1);
      expect(problems[0]).toMatch(/^最新の「公開の判定」/);
    }
    expect(
      problemsOf({
        reviews: [verdict(), verdict(no, { ...later, state: "DISMISSED" })],
      }),
    ).toEqual(["最新の「公開の判定」が取り消されている"]);
    // ふつうのレビューの記録が「公開の判定」に触れていても、判定とは見なさない
    const review = verdict(
      () =>
        "## レビューの記録\n\n- 結果：問題なし\n- 公開の判定の印は後で見る\n",
      later,
    );
    expect(problemsOf({ reviews: [verdict(), review] })).toEqual([]);
  });

  it("識別子が途中で切れた時、形が違う時、2つある時は、別の会話と見なさない", () => {
    const unknown = [
      "session_01Reviewer0000",
      "another-review-session-long",
      "64ed9748-4bff-5be0-95c3-8f569ef3d6c9",
      "session_01Reviewer00000000000000x",
      "session_01Reviewer00000000000000、session_01Other000000000000000000",
    ];
    for (const session of unknown) {
      expect(
        problemsOf({
          reviews: [
            verdict((body) =>
              body.replace("session_01Reviewer00000000000000", session),
            ),
          ],
        }),
        session,
      ).toEqual(["判定したセッションの識別子を読めない"]);
      expect(problemsOf({ authors: [[600, session]] }), session).toEqual([
        "作ったセッションの分からないPR：#600",
      ]);
    }
  });

  it("main に無い変更がリリース候補に直接入っていれば、公開しない", () => {
    expect(problemsOf({ strayCommits: ["abc1234"] })).toEqual([
      "main に無い変更が、リリース候補に直接入っている：abc1234",
    ]);
    // 中身がどちらかの親と同じマージは数えず、混ぜたマージと、写しでないコミットは数える
    const trees = { m1: "T1", p1: "T1", p2: "T2", m2: "T9", p3: "T3" };
    const parents = { m1: "p1\np2", m2: "p1\np3" };
    const git = (args) => {
      if (args.includes("--cherry-pick")) return "c1\n";
      if (args.includes("--merges")) return "m1\nm2\n";
      const [name] = args[1].split("^");
      return args[1].endsWith("^@") ? parents[name] : trees[name];
    };
    expect(strayCommitsOf(git)).toEqual(["c1", "m2"]);
  });

  it("保存の形が変わった版は、レビューの役が「6 保存の形」をクリアと書いた時だけ補える。変わっていないのに読めない時は補えない", () => {
    const results = { ...allClear, 6: [UNKNOWN, "変わった"] };
    const reviews = [
      verdict((body) =>
        body.replace("- 11 ", "- 6 保存の形：クリア（移し替えの試験）\n- 11 "),
      ),
    ];
    const stopped = ["6 保存の形：確かめられない"];
    expect(problemsOf({ results, reviews, schemaChanged: true })).toEqual([]);
    expect(problemsOf({ results, schemaChanged: true })).toEqual(stopped);
    expect(problemsOf({ results, reviews })).toEqual(stopped);
  });

  it("前の版の照らし合わせが判断書に無ければ、次の版を公開しない", () => {
    expect(problemsOf({ previousChecked: false })).toEqual([
      "前の版の公開の判定の照らし合わせが、判断書に無い",
    ]);
    const row = (result, evidence) =>
      `| 項目 | 結果 | 根拠 |\n| --- | --- | --- |\n| 公開の判定の照らし合わせ | ${result} | ${evidence} |\n`;
    expect(verdictWasChecked(row("合った", "session_x、実行のURL"))).toBe(true);
    expect(verdictWasChecked(row("合った", ""))).toBe(false);
    expect(verdictWasChecked(row("合った（3件）", "session_x"))).toBe(true);
    expect(verdictWasChecked(row("合わない", "session_x"))).toBe(false);
    expect(verdictWasChecked(row("合ったか確かめていない", "x"))).toBe(false);
    expect(verdictWasChecked(row("", ""))).toBe(false);
    expect(verdictWasChecked("")).toBe(false);
  });
});
