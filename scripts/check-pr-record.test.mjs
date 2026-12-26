import { describe, expect, it } from "vitest";
import {
  isTrustedReview,
  sameChangedLines,
  sameOwnLinesInDocs,
  chosenKinds,
  parseReview,
  problems,
  startReportProblem,
  unchangedTestFiles,
  ownFirstCommitAt,
  stepLines,
} from "./check-pr-record.mjs";

const body = (kind, steps, author = "session-a") =>
  [
    "## 変更の種類",
    "",
    ...["機能", "文書", "記録"].map(
      (k) => `- [${k === kind ? "x" : " "}] ${k}`,
    ),
    "",
    "## 手順の記録",
    "",
    ...steps,
    "",
    `作ったセッション：${author}`,
  ].join("\n");

const docSteps = [
  "- [x] S5 利用者向けの文書：docs/release-notes.md",
  "- [x] S6 個人情報と秘密：含めていない",
  "- [x] S7 作業記録：2026-12-15 20:10 の行",
];

const review = (fields = {}) => {
  const f = {
    役割: "レビュー",
    レビューしたセッション: "session-b",
    見たコミット: "abc123",
    結果: "問題なし",
    ...fields,
  };
  return [
    "## レビューの記録",
    ...Object.entries(f).map(([k, v]) => `- ${k}：${v}`),
  ].join("\n");
};

const ok = {
  reviews: [review()],
  prFiles: [
    "docs/a.md",
    "docs/records/work-log.md",
    "docs/records/usage-log.md",
  ],
  filesSince: () => [],
};

describe("PRの本文を読む", () => {
  it("選んだ種類と、手順の印と根拠を読む", () => {
    const text = body("文書", docSteps);
    expect(chosenKinds(text)).toEqual(["文書"]);
    expect(stepLines(text).get("S5")).toEqual({
      checked: true,
      evidence: "docs/release-notes.md",
    });
  });

  it("レビューの記録を読む", () => {
    expect(parseReview(review())).toEqual({
      role: "レビュー",
      session: "session-b",
      commit: "abc123",
      result: "問題なし",
    });
    expect(parseReview("LGTM")).toBeUndefined();
  });
});

describe("PRの記録の欠け", () => {
  it("手順と、別のセッションのレビューがそろえば通る", () => {
    expect(problems({ body: body("文書", docSteps), ...ok })).toEqual([]);
  });

  it("種類が無い時は落とす", () => {
    expect(problems({ body: body("無し", docSteps), ...ok })).toEqual([
      "変更の種類が選ばれていません（PRの本文の「変更の種類」）",
    ]);
  });

  it("印の無い手順、根拠の無い手順、理由の無い対象外、無い手順を落とす", () => {
    const steps = [
      "- [ ] S5 利用者向けの文書：docs/a.md",
      "- [x] S6 個人情報と秘密：",
      "- [x] S7 作業記録：対象外",
    ];
    expect(problems({ body: body("機能", steps), ...ok }).slice(0, 7)).toEqual([
      "S1：手順の記録の行がありません",
      "S2：手順の記録の行がありません",
      "S3：手順の記録の行がありません",
      "S4：手順の記録の行がありません",
      "S5：印が付いていません",
      "S6：根拠が書いてありません",
      "S7：対象外の理由が書いてありません",
    ]);
  });

  it("作ったセッションと同じセッションのレビューは通さない", () => {
    expect(
      problems({ body: body("文書", docSteps, "session-b"), ...ok }),
    ).toEqual([
      "S10：作ったセッションと同じセッションのレビューは、レビューになりません",
    ]);
  });

  it("レビューが無い時、直してほしいの時は落とす", () => {
    expect(
      problems({ body: body("文書", docSteps), ...ok, reviews: ["LGTM"] }),
    ).toEqual(["S10：作成とは別のセッションのレビューの記録がありません"]);
    expect(
      problems({
        body: body("文書", docSteps),
        ...ok,
        reviews: [review({ 結果: "直してほしい" })],
      }),
    ).toEqual(["S10：最後のレビューの結果が「直してほしい」です"]);
  });

  it("レビューの後にPRのファイルが変わればやり直し。記録だけの変更とほかのPRの変更は除く", () => {
    const changed = ["docs/a.md", "docs/records/work-log.md", "src/other.ts"];
    expect(
      problems({
        body: body("文書", docSteps),
        ...ok,
        prFiles: [
          "docs/a.md",
          "docs/records/work-log.md",
          "docs/records/usage-log.md",
        ],
        filesSince: () => changed,
      }),
    ).toEqual([
      "S10：レビューの後に変わったファイルがあります（docs/a.md）。もう一度のレビューが要ります",
    ]);
    expect(
      problems({
        body: body("文書", docSteps),
        ...ok,
        prFiles: ["docs/records/work-log.md", "docs/records/usage-log.md"],
        filesSince: () => changed,
      }),
    ).toEqual([]);
  });

  it("main を取り込んだだけで、このPRの足した行と消した行が変わらないファイルは、もう一度のレビューを求めない", () => {
    const changed = ["docs/a.md", "docs/b.md"];
    expect(
      problems({
        body: body("文書", docSteps),
        ...ok,
        prFiles: [
          "docs/a.md",
          "docs/b.md",
          "docs/records/work-log.md",
          "docs/records/usage-log.md",
        ],
        filesSince: () => changed,
        sameOwnChange: (_commit, file) => file === "docs/a.md",
      }),
    ).toEqual([
      "S10：レビューの後に変わったファイルがあります（docs/b.md）。もう一度のレビューが要ります",
    ]);
  });

  it("パッチの中身を順のまま比べ、位置の番号だけを見ない。動かした変更と、パッチが無い時は同じとみなさない", () => {
    const before = "@@ -1,2 +1,3 @@ f\n 前\n+足した行\n 後";
    const shifted = "@@ -10,2 +10,3 @@ f\n 前\n+足した行\n 後";
    const moved = "@@ -10,2 +10,3 @@ g\n 別の前\n+足した行\n 別の後";
    const swapped = "@@ -1,3 +1,4 @@\n 前\n+二\n+一\n 後";
    const original = "@@ -1,3 +1,4 @@\n 前\n+一\n+二\n 後";
    expect(sameChangedLines(before, shifted)).toBe(true);
    expect(sameChangedLines(before, moved)).toBe(false);
    expect(sameChangedLines(original, swapped)).toBe(false);
    expect(sameChangedLines(before, undefined)).toBe(false);
  });

  it("確かめの仕組みのファイルは、パッチが同じでも、レビューの後に変われば、もう一度のレビューを求める", () => {
    const file = ".github/workflows/pr-record.yml";
    expect(
      problems({
        body: body("文書", docSteps),
        ...ok,
        prFiles: [
          file,
          "docs/records/work-log.md",
          "docs/records/usage-log.md",
        ],
        filesSince: () => [file],
        sameOwnChange: () => true,
      }).some((p) =>
        p.includes(`レビューの後に変わったファイルがあります（${file}）`),
      ),
    ).toBe(true);
  });

  it("確かめの仕組みのファイルを変えたPRは、レビューの記録に確かめの変更を求める", () => {
    const prFiles = [
      ".github/workflows/pr-record.yml",
      "docs/a.md",
      "docs/records/work-log.md",
      "docs/records/usage-log.md",
    ];
    expect(problems({ body: body("文書", docSteps), ...ok, prFiles })).toEqual([
      "S10：確かめの仕組みのファイル（.github/workflows/pr-record.yml）を変えています。レビューの記録に「- 確かめの変更：緩んでいない」が要ります",
    ]);
    expect(
      problems({
        body: body("文書", docSteps),
        ...ok,
        prFiles,
        reviews: [review({ 確かめの変更: "緩んでいない" })],
      }),
    ).toEqual([]);
  });

  it("見たコミットが履歴に無ければ落とす", () => {
    expect(
      problems({
        body: body("文書", docSteps),
        ...ok,
        filesSince: () => undefined,
      }),
    ).toEqual(["S10：見たコミット abc123 がこのPRの履歴にありません"]);
  });

  it("記録だけの種類はレビューを求めない", () => {
    const steps = [
      "- [x] S6 個人情報と秘密：含めていない",
      "- [x] S7 作業記録：20:10 の行",
    ];
    expect(
      problems({
        body: body("記録", steps, ""),
        reviews: [],
        prFiles: ["docs/records/work-log.md", "docs/records/usage-log.md"],
        filesSince: () => [],
      }),
    ).toEqual([]);
  });
});

describe("リリースPR", () => {
  const releaseBody = (s11) =>
    [
      "## 変更の種類",
      "",
      "- [x] リリース",
      "",
      "## 手順の記録",
      "",
      "- [x] S6 個人情報と秘密：含めていない",
      `- [x] S11 リリース前の手順：${s11}`,
      "",
      "作ったセッション：session-a",
    ].join("\n");

  it("実行の記録へのリンクと、別のセッションのレビューがあれば通る", () => {
    expect(
      problems({
        ...ok,
        baseRef: "release",
        body: releaseBody("docs/records/releases/0.1.0.md"),
      }),
    ).toEqual([]);
  });

  it("実行の記録へのリンクが無いと通らない", () => {
    expect(
      problems({ ...ok, baseRef: "release", body: releaseBody("済んだ") }),
    ).toEqual([
      "S11：実行の記録（docs/records/releases/版.md）へのリンクがありません",
    ]);
  });

  it("レビューが無いと通らない", () => {
    expect(
      problems({
        ...ok,
        baseRef: "release",
        reviews: [],
        body: releaseBody("docs/records/releases/0.1.0.md"),
      }),
    ).toEqual(["S10：作成とは別のセッションのレビューの記録がありません"]);
  });
});

describe("選んだ種類と中身が合うか", () => {
  const steps = [
    "- [x] S6 個人情報と秘密：含めていない",
    "- [x] S7 作業記録：20:10 の行",
  ];
  const kindBody = (kind) =>
    [
      "## 変更の種類",
      "",
      `- [x] ${kind}`,
      "",
      "## 手順の記録",
      "",
      ...steps,
      "- [x] S9 承認の記録だけ：0052 だけ",
      "- [x] S11 リリース前の手順：docs/records/releases/0.1.0.md",
      "",
      "作ったセッション：session-a",
    ].join("\n");

  it("先が release のPRは「リリース」を選ばないと通らない", () => {
    expect(
      problems({ ...ok, body: body("文書", docSteps), baseRef: "release" }),
    ).toContain("先が release のPRは、変更の種類に「リリース」を選びます");
  });

  it("先が main のPRは「リリース」を選べない", () => {
    expect(problems({ ...ok, body: kindBody("リリース") })).toContain(
      "「リリース」は、先が release のPRだけが選べます",
    );
  });

  it("「記録」は作業記録と使用量の記録だけの時に通る", () => {
    const run = (prFiles) =>
      problems({
        body: kindBody("記録"),
        reviews: [],
        prFiles,
        filesSince: () => [],
      });
    expect(
      run(["docs/records/work-log.md", "docs/records/usage-log.md"]),
    ).toEqual([]);
    expect(
      run([
        "docs/records/work-log.md",
        "docs/records/usage-log.md",
        "src/ui/App.tsx",
      ]),
    ).toEqual([
      "「記録」は、変えたファイルが docs/records/work-log.md、docs/records/usage-log.md だけの時だけ選べます",
    ]);
  });

  it("「承認」は意思決定の記録だけの時に通る", () => {
    const run = (prFiles) =>
      problems({
        body: kindBody("承認"),
        reviews: [],
        prFiles,
        filesSince: () => [],
      });
    expect(run(["docs/records/decisions/0052-a.md"])).toEqual([]);
    expect(run(["docs/records/decisions/0052-a.md", "README.md"])).toEqual([
      "「承認」は、変えたファイルが docs/records/decisions/ だけの時だけ選べます",
    ]);
  });
});

describe("不具合のPR", () => {
  const bugBody = (s12) =>
    [
      "## 変更の種類",
      "",
      "- [x] 不具合",
      "",
      "## 手順の記録",
      "",
      ...["S1", "S2", "S3", "S4", "S5", "S6", "S7"].map(
        (id) => `- [x] ${id} 手順：対象外（試し）`,
      ),
      `- [x] S12 再発防止と水平展開：${s12}`,
      "- [x] S13 着手の報告：19:30",
      "",
      "作ったセッション：session-a",
    ].join("\n");

  it("不具合の記録へのリンクがあり、そのファイルをPRで直していれば通る", () => {
    expect(
      problems({
        ...ok,
        prFiles: [...ok.prFiles, "docs/records/defects.md"],
        body: bugBody("docs/records/defects.md の D-001"),
      }),
    ).toEqual([]);
  });

  it("RT-16 1件1ファイルの不具合の記録へのリンクでも通る", () => {
    expect(
      problems({
        ...ok,
        prFiles: [...ok.prFiles, "docs/records/defects/D-057.md"],
        body: bugBody("docs/records/defects/D-057.md"),
      }),
    ).toEqual([]);
  });

  it("RT-16 リンクの先の記録をPRで足していないと通らない", () => {
    expect(
      problems({ ...ok, body: bugBody("docs/records/defects/D-057.md") }),
    ).toEqual([
      "S12：リンクの先（docs/records/defects/D-057.md）を、このPRで足していません",
    ]);
  });

  it("不具合の記録へのリンクが無いと通らない", () => {
    expect(problems({ ...ok, body: bugBody("直した") })).toEqual([
      "S12：不具合の記録（docs/records/defects/D-番号.md）へのリンクがありません",
    ]);
  });
});

describe("作業記録と使用量の記録（D-021）", () => {
  it("S7 は、作業記録と使用量の記録の両方に行を足していないと通らない", () => {
    const run = (prFiles) =>
      problems({ body: body("文書", docSteps), ...ok, prFiles });
    expect(run(["docs/a.md", "docs/records/work-log.md"])).toEqual([
      "S7：docs/records/usage-log.md に行を足していません（docs/changes/ の追記でもよい）",
    ]);
    expect(run(["docs/a.md"])).toEqual([
      "S7：docs/records/work-log.md、docs/records/usage-log.md に行を足していません（docs/changes/ の追記でもよい）",
    ]);
  });
});

describe("S13 着手の報告", () => {
  const featureBody = (s13) =>
    [
      "## 変更の種類",
      "",
      "- [x] 機能",
      "",
      "## 手順の記録",
      "",
      ...["S1", "S2", "S3", "S4", "S5", "S6", "S7"].map(
        (id) => `- [x] ${id} 手順：対象外（試し）`,
      ),
      ...(s13 === undefined ? [] : [`- [x] S13 着手の報告：${s13}`]),
      "",
      "作ったセッション：session-a",
    ].join("\n");

  it("機能のPRで、着手の報告の時刻があれば通る", () => {
    expect(
      problems({ ...ok, body: featureBody("19:30 にスレッドで報告") }),
    ).toEqual([]);
  });

  it("機能のPRで、着手の報告の行が無いか、時刻が無いと通らない", () => {
    expect(problems({ ...ok, body: featureBody(undefined) })).toContain(
      "S13：手順の記録の行がありません",
    );
    expect(problems({ ...ok, body: featureBody("報告した") })).toContain(
      "S13：着手の報告をした時刻（日本時間の 時:分）が書いてありません",
    );
  });

  it("機能のPRは、着手の報告を対象外にできない", () => {
    expect(
      problems({ ...ok, body: featureBody("対象外（急ぎの直し）") }),
    ).toContain(
      "S13：着手の報告は対象外にできません。忘れた時は「漏れ：」で始めて、遅れて報告した時刻、理由、気づいた時刻、再発防止、マネージャーの判断で例外とすることを書きます",
    );
  });

  it("着手の報告が最初のコミットより後なら、作り終えてからの報告として落とす", () => {
    // 最初のコミットは日本時間 2026-12-24 19:27
    const firstCommitAt = "2026-12-24T10:27:00Z";
    const run = (evidence) => startReportProblem(evidence, { firstCommitAt });
    expect(run("19:22 にスレッドで報告")).toBeUndefined();
    expect(run("19:27 にスレッドで報告")).toBeUndefined();
    expect(run("19:40 にスレッドで報告")).toBe(
      "S13：着手の報告（2026-12-24 19:40）が、最初のコミット（2026-12-24 19:27）より後です。着手する時に報告します",
    );
    expect(run("2026-12-23 23:50 にスレッドで報告")).toBeUndefined();
    expect(run("対象外（公開の記録）")).toMatch(
      /^S13：着手の報告は対象外にできません/,
    );
  });

  describe("着手の報告と比べる最初のコミット（#518）", () => {
    // 5dcd0bb は先に main へマージした #517 にも入っていたコミット。#518 の作業は 0379dbd から
    const commits = [
      { sha: "5dcd0bb", date: "2026-12-25T05:42:00Z" },
      { sha: "0379dbd", date: "2026-12-25T06:07:00Z" },
    ];
    const pr518 = { number: 518, baseRef: "main" };
    const pullsWith = (pulls) => (sha) =>
      sha === "5dcd0bb"
        ? pulls
        : [{ number: 518, merged_at: null, base: { ref: "main" } }];

    it("先に同じ先へマージされた別のPRのコミットは数えず、そのPRの作業の最初のコミットと比べる", () => {
      const first = ownFirstCommitAt(
        commits,
        pullsWith([
          {
            number: 517,
            merged_at: "2026-12-25T07:19:00Z",
            base: { ref: "main" },
          },
          { number: 518, merged_at: null, base: { ref: "main" } },
        ]),
        pr518,
      );
      expect(first).toBe("2026-12-25T06:07:00Z");
      // 日本時間 15:01 の報告は、作業の最初のコミット（15:07）より先なので通る
      expect(
        startReportProblem("2026-12-25 15:01 にスレッドで報告", {
          firstCommitAt: first,
        }),
      ).toBeUndefined();
    });

    it("わざと遅らせた報告は、今までどおり落とす", () => {
      const first = ownFirstCommitAt(
        commits,
        pullsWith([
          {
            number: 517,
            merged_at: "2026-12-25T07:19:00Z",
            base: { ref: "main" },
          },
        ]),
        pr518,
      );
      expect(
        startReportProblem("2026-12-25 15:30 にスレッドで報告", {
          firstCommitAt: first,
        }),
      ).toBe(
        "S13：着手の報告（2026-12-25 15:30）が、最初のコミット（2026-12-25 15:07）より後です。着手する時に報告します",
      );
    });

    it("閉じただけのPR、先の違うPR、このPR自身に入ったコミットは数えたままにし、見せかけでは避けられない", () => {
      for (const pulls of [
        // 別のPRを作って閉じただけ（マージしていない）
        [{ number: 600, merged_at: null, base: { ref: "main" } }],
        // 別の先（release など）へマージしたPR
        [
          {
            number: 601,
            merged_at: "2026-12-25T07:00:00Z",
            base: { ref: "release" },
          },
        ],
        // このPR自身
        [
          {
            number: 518,
            merged_at: "2026-12-25T07:00:00Z",
            base: { ref: "main" },
          },
        ],
        // どのPRにも入っていない
        [],
      ]) {
        expect(ownFirstCommitAt(commits, pullsWith(pulls), pr518)).toBe(
          "2026-12-25T05:42:00Z",
        );
      }
    });

    it("どのコミットも先に入った別のPRのものなら、比べるコミットは無い", () => {
      const merged = () => [
        {
          number: 517,
          merged_at: "2026-12-25T07:19:00Z",
          base: { ref: "main" },
        },
      ];
      expect(ownFirstCommitAt(commits, merged, pr518)).toBeUndefined();
    });
  });

  it("#502 着手の報告の漏れは、書くことがそろい、レビュー役が確かめた時だけ通る", () => {
    const firstCommitAt = "2026-12-24T15:20:00Z";
    const miss =
      "漏れ：作り始める前に報告を出し忘れた。理由は依頼を受けてすぐ作り始めたため。00:30 に気づき、00:31 に遅れて報告した。再発防止は依頼の作業も先に着手を出すこと。マネージャーの判断で例外とする";
    expect(startReportProblem(miss, { firstCommitAt })).toBeUndefined();
    expect(startReportProblem("漏れ：忘れた", { firstCommitAt })).toBe(
      "S13：着手の報告の漏れに、遅れて報告した時刻、理由、気づいた時刻、再発防止、例外とすることが書いてありません",
    );
    const run = (reviews) =>
      problems({
        ...ok,
        prFiles: [...ok.prFiles, "src/ui/App.tsx"],
        firstCommitAt,
        body: body("文書", [...docSteps, `- [x] S13 着手の報告：${miss}`]),
        reviews,
      });
    const needsReviewer =
      "S13：着手の報告の漏れは、レビュー役の確認（レビューの記録の「- 着手の報告の漏れ：確かめた」）が要ります";
    expect(run([review()])).toContain(needsReviewer);
    expect(run([review({ 着手の報告の漏れ: "確かめた" })])).toEqual([]);
  });

  it("文書のPRは、画面か紹介サイトを変える時だけ要る", () => {
    expect(problems({ ...ok, body: body("文書", docSteps) })).toEqual([]);
    expect(
      problems({
        ...ok,
        prFiles: [...ok.prFiles, "public/index.html"],
        body: body("文書", docSteps),
      }),
    ).toContain("S13：手順の記録の行がありません");
  });
});

describe("レビューの書き手", () => {
  it("D-063 共同作業者、オーナー、組織の人のレビューだけを数え、ほかの人と取り消されたレビューは数えない", () => {
    const review = (author_association, state = "COMMENTED") => ({
      author_association,
      state,
    });
    expect(isTrustedReview(review("COLLABORATOR"))).toBe(true);
    expect(isTrustedReview(review("OWNER"))).toBe(true);
    expect(isTrustedReview(review("MEMBER"))).toBe(true);
    expect(isTrustedReview(review("NONE"))).toBe(false);
    expect(isTrustedReview(review("CONTRIBUTOR"))).toBe(false);
    expect(isTrustedReview(review("FIRST_TIME_CONTRIBUTOR"))).toBe(false);
    expect(isTrustedReview(review("COLLABORATOR", "DISMISSED"))).toBe(false);
  });
});

describe("S3 の試験のファイル（D-076）", () => {
  it("根拠に書いた試験のファイルをPRで変えていないと挙げる", () => {
    expect(
      unchangedTestFiles(
        "AC-K85（src/ui/App.test.tsx）と AC-K86（e2e/mobile.spec.ts）",
        ["src/ui/Notices.tsx", "e2e/mobile.spec.ts"],
      ),
    ).toEqual(["src/ui/App.test.tsx"]);
  });

  it("書いた試験のファイルをすべて変えていれば無い", () => {
    expect(
      unchangedTestFiles("AC-K85（src/ui/App.test.tsx）", [
        "src/ui/App.test.tsx",
      ]),
    ).toEqual([]);
  });

  it("ファイルの名前を書いていない根拠は見ない", () => {
    expect(unchangedTestFiles("対象外（文書だけ）", [])).toEqual([]);
  });

  it("機能のPRで、S3 に書いた試験のファイルを変えていないと通らない", () => {
    const text = [
      "## 変更の種類",
      "",
      "- [x] 機能",
      "",
      "## 手順の記録",
      "",
      "- [x] S1 誰のどの課題：P-04",
      "- [x] S2 シナリオ：src/ui の試験が通った",
      "- [x] S3 試験：AC-K85（src/ui/App.test.tsx）",
      "- [x] S4 法令：変えない",
      "- [x] S5 文書：docs/manual/feature-reference.md",
      "- [x] S6 秘密：無い",
      "- [x] S7 記録：docs/changes/ の行",
      "- [x] S13 着手の報告：08:51",
      "",
      "作ったセッション：session-a",
    ].join("\n");
    expect(
      problems({
        ...ok,
        prFiles: [...ok.prFiles, "src/ui/Notices.tsx"],
        body: text,
        firstCommitAt: undefined,
      }),
    ).toContain(
      "S3：根拠に書いた試験のファイル（src/ui/App.test.tsx）を、このPRで変えていません",
    );
  });
});

describe("文書の、足した行と消した行だけの比べ（トークン効率の見直し）", () => {
  const file = "docs/requirements/acceptance-criteria.md";
  const lines = (...rows) => rows.join("\n");
  const before = {
    patch:
      "@@ -3,3 +3,4 @@\n | AC-K83 | 前 |\n | AC-K85 | 前 |\n+| AC-K86 | 足した行 |\n ## L その他",
    text: lines(
      "# 受け入れ基準",
      "## K 使いやすさ",
      "| AC-K83 | 前 |",
      "| AC-K85 | 前 |",
      "| AC-K86 | 足した行 |",
      "## L その他",
      "| AC-L01 | 後 |",
    ),
  };
  // main を取り込み、隣に別のPRの行（AC-K84）が入った後
  const after = {
    patch:
      "@@ -4,3 +4,4 @@\n | AC-K84 | 別のPR |\n | AC-K85 | 前 |\n+| AC-K86 | 足した行 |\n ## L その他",
    text: lines(
      "# 受け入れ基準",
      "## K 使いやすさ",
      "| AC-K83 | 前 |",
      "| AC-K84 | 別のPR |",
      "| AC-K85 | 前 |",
      "| AC-K86 | 足した行 |",
      "## L その他",
      "| AC-L01 | 後 |",
    ),
  };

  it("決めた文書で、足した行と見出しが同じなら、前後の行が変わっても同じ変更とみなす", () => {
    expect(sameChangedLines(before.patch, after.patch)).toBe(false);
    expect(sameOwnLinesInDocs(file, before, after)).toBe(true);
  });

  it("足した行の中身が変わると、同じ変更とみなさない", () => {
    const edited = {
      patch: after.patch.replace("足した行", "書き換えた行"),
      text: after.text.replace("足した行", "書き換えた行"),
    };
    expect(sameOwnLinesInDocs(file, before, edited)).toBe(false);
  });

  it("足した行が増えると、同じ変更とみなさない", () => {
    const more = {
      patch: after.patch.replace(
        " ## L その他",
        "+| AC-K87 | 増やした行 |\n ## L その他",
      ),
      text: after.text.replace(
        "## L その他",
        "| AC-K87 | 増やした行 |\n## L その他",
      ),
    };
    expect(sameOwnLinesInDocs(file, before, more)).toBe(false);
  });

  it("足した行を別の見出しの下へ動かすと、同じ変更とみなさない", () => {
    const moved = {
      patch: "@@ -7,1 +7,2 @@\n | AC-L01 | 後 |\n+| AC-K86 | 足した行 |",
      text: lines(
        "# 受け入れ基準",
        "## K 使いやすさ",
        "| AC-K83 | 前 |",
        "| AC-K84 | 別のPR |",
        "| AC-K85 | 前 |",
        "## L その他",
        "| AC-L01 | 後 |",
        "| AC-K86 | 足した行 |",
      ),
    };
    expect(sameOwnLinesInDocs(file, before, moved)).toBe(false);
  });

  it("足した行の並びを入れ替えると、同じ変更とみなさない", () => {
    const head = lines("# 受け入れ基準", "## K 使いやすさ", "| AC-K83 | 前 |");
    const two = {
      patch:
        "@@ -3,1 +3,3 @@\n | AC-K83 | 前 |\n+| AC-K86 | 一 |\n+| AC-K87 | 二 |",
      text: lines(head, "| AC-K86 | 一 |", "| AC-K87 | 二 |"),
    };
    const swapped = {
      patch:
        "@@ -3,1 +3,3 @@\n | AC-K83 | 前 |\n+| AC-K87 | 二 |\n+| AC-K86 | 一 |",
      text: lines(head, "| AC-K87 | 二 |", "| AC-K86 | 一 |"),
    };
    expect(sameOwnLinesInDocs(file, two, swapped)).toBe(false);
  });

  it("規則と手順、決定の記録、判断書、コードと試験、決めていない文書には使わない", () => {
    for (const other of [
      "Agent.md",
      "CLAUDE.md",
      "docs/process.md",
      "docs/records/decisions/0048-approval-criteria.md",
      "docs/release-decision/0.9.0.md",
      "src/ui/App.test.tsx",
      "docs/compliance/legal-matrix.md",
    ]) {
      expect(sameOwnLinesInDocs(other, before, after), other).toBe(false);
    }
    expect(
      sameOwnLinesInDocs(file, before, { patch: undefined, text: "" }),
    ).toBe(false);
  });
});
