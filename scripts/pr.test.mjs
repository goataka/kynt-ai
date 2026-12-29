import { describe, expect, it } from "vitest";
import {
  addUsageRow,
  branchPlan,
  addWorkLogRow,
  japanNow,
  landProblems,
  lastRecordRun,
  noteProblems,
  pullsToTake,
  withReviewStep,
} from "./pr.mjs";

const base = { branch: "chore/x", date: "2026-12-29", time: "20:10" };
const work = { ...base, role: "開発", record: "道具を作った" };
const usage = {
  ...base,
  role: "開発",
  work: "道具を作る",
  calls: "9",
  start: "19:50:00",
};

const review = (result, commit = "abcdef1", over = {}) => ({
  id: 7,
  author_association: "COLLABORATOR",
  state: "COMMENTED",
  body: `## レビューの記録\n\n- 役割：レビュー\n- レビューしたセッション：session_b\n- 見たコミット：${commit}\n- 結果：${result}`,
  ...over,
});
const pull = {
  state: "open",
  base: { ref: "main" },
  head: { sha: "abcdef1234567890" },
};

describe("記録の行を足す", () => {
  it("日本の日付と時刻にする", () => {
    expect(japanNow(Date.parse("2026-12-29T15:05:00Z"))).toEqual({
      date: "2026-12-30",
      time: "00:05",
    });
  });

  it("見出しと行を足し、同じ文は2行にせず、日が変われば見出しを足す", () => {
    const first = addWorkLogRow("", work);
    expect(first).toBe(
      "# 作業記録の追記（chore/x）\n\n## 2026-12-29\n\n- 20:10 AI、開発：道具を作った\n",
    );
    expect(addWorkLogRow(first, { ...work, time: "20:20" })).toBe(first);
    const next = addWorkLogRow(first, {
      ...work,
      date: "2026-12-30",
      record: "直した",
    });
    expect(next.startsWith(first)).toBe(true);
    expect(next).toContain("\n## 2026-12-30\n\n- 20:10 AI、開発：直した\n");
  });

  it("使用量の始まりはメモの時刻で、前の行の終わりでは埋めない。終わりより後にはしない", () => {
    const first = addUsageRow("", usage);
    expect(first).toContain(
      "| 2026-12-29 | 19:50 | 20:10 | 道具を作る | 開発 |",
    );
    const second = addUsageRow(first, {
      ...usage,
      time: "23:30",
      start: "23:20",
    });
    expect(second.startsWith(first)).toBe(true);
    expect(second).toContain("| 2026-12-29 | 23:20 | 23:30 | 道具を作る |");
    expect(addUsageRow("", { ...usage, start: "21:00" })).toContain(
      "| 20:10 | 20:10 |",
    );
  });

  it("2回目からは、今回の始まりと、前と違う記録の文が要る", () => {
    const fields = new Map(
      ["題名", "種類", "セッション", "作業", "着手"].map((k) => [k, "x"]),
    )
      .set("記録", "道具を作った")
      .set("回数", "3");
    expect(noteProblems(fields)).toEqual([]);
    const logs = {
      work: addWorkLogRow("", work),
      usage: addUsageRow("", usage),
    };
    expect(noteProblems(fields, logs).join()).toMatch(/開始.*前と同じ/);
    fields.set("開始", "23:20").set("記録", "指摘を直した");
    expect(noteProblems(fields, logs)).toEqual([]);
  });

  it("メモに足りない欄と、数字でない回数を挙げる", () => {
    const fields = new Map([
      ["題名", "a"],
      ["種類", "設定"],
      ["セッション", "s"],
      ["記録", "b"],
      ["回数", "約5"],
    ]);
    expect(noteProblems(fields)).toEqual([
      "メモに「作業：」がありません",
      "メモの「回数：」は数字だけにします",
      "メモに「着手：」か「開始：」がありません",
    ]);
  });
});

describe("メモの「枝」", () => {
  it("書いた枝でない所にいる時は、新しいブランチを作る。変更が残っていれば止まる", () => {
    const plan = (current, dirty = false) =>
      branchPlan({ wanted: "chore/a", current, dirty });
    expect(plan("")).toEqual({ make: true });
    expect(plan("docs/old")).toEqual({ make: true });
    expect(plan("docs/old", true).problem).toContain("docs/old");
    expect(plan("chore/a", true)).toEqual({ make: false });
    expect(branchPlan({ current: "docs/old", dirty: true })).toEqual({
      make: false,
    });
  });
});

describe("マージの前の確かめ", () => {
  it("最後のレビューが、今の先頭を見た「問題なし」の時だけ進む", () => {
    expect(landProblems({ pull, reviews: [review("問題なし")] })).toEqual([]);
  });

  it.each([
    ["レビューが無い", [], "レビューの記録がありません"],
    [
      "後から差し戻された",
      [review("問題なし"), review("直してほしい")],
      "直してほしい",
    ],
    ["前のコミットを見た", [review("問題なし", "1234567")], "違います"],
    [
      "取り消されたレビュー",
      [review("問題なし", "abcdef1", { state: "DISMISSED" })],
      "ありません",
    ],
    [
      "外の人のレビュー",
      [review("問題なし", "abcdef1", { author_association: "NONE" })],
      "ありません",
    ],
  ])("%s時は止まる", (_, reviews, message) => {
    expect(landProblems({ pull, reviews }).join()).toContain(message);
  });

  const words = (state, association, login, at) => ({
    id: 9,
    user: { login },
    author_association: association,
    state,
    body: "これは入れないで",
    submitted_at: at,
  });
  const ok = {
    ...review("問題なし"),
    user: { login: "goabot" },
    submitted_at: "2026-12-29T10:00:00Z",
  };
  const later = "2026-12-29T11:00:00Z";
  const earlier = "2026-12-29T09:00:00Z";

  it.each([
    ["オーナーの変更の求め", ["CHANGES_REQUESTED", "OWNER", "goataka", later]],
    [
      "前に付いた変更の求め",
      ["CHANGES_REQUESTED", "OWNER", "goataka", earlier],
    ],
    [
      "共同作業者の変更の求め",
      ["CHANGES_REQUESTED", "COLLABORATOR", "x", later],
    ],
    ["記録の後のオーナーのコメント", ["COMMENTED", "OWNER", "goataka", later]],
  ])("%sがあれば止まり、本文を出す", (_, args) => {
    const added = words(...args);
    const reviews = [ok, added].sort((a, b) =>
      a.submitted_at.localeCompare(b.submitted_at),
    );
    expect(landProblems({ pull, reviews }).join()).toContain(
      "これは入れないで",
    );
  });

  it("記録の後にオーナーが会話の欄に書いた時も止まる。前のものと、ほかの人のものでは止まらない", () => {
    const comment = (author_association, created_at) => ({
      id: 3,
      author_association,
      created_at,
      body: "入れないで",
    });
    const found = (c) =>
      landProblems({ pull, reviews: [ok], comments: [c] }).join();
    expect(found(comment("OWNER", later))).toContain("入れないで");
    expect(found(comment("OWNER", earlier))).toBe("");
    expect(found(comment("COLLABORATOR", later))).toBe("");
  });

  it("取り消された求め、後で承認に変えた求め、外の人の求め、記録の前のコメントでは止まらない", () => {
    const passes = [
      [words("DISMISSED", "OWNER", "goataka", later)],
      [
        words("CHANGES_REQUESTED", "OWNER", "goataka", earlier),
        words("APPROVED", "OWNER", "goataka", later),
      ],
      [words("CHANGES_REQUESTED", "NONE", "y", later)],
      [words("COMMENTED", "OWNER", "goataka", earlier)],
    ];
    for (const added of passes) {
      const reviews = [ok, ...added].sort((a, b) =>
        a.submitted_at.localeCompare(b.submitted_at),
      );
      expect(landProblems({ pull, reviews })).toEqual([]);
    }
  });

  it("リリースPRと、閉じたPRは入れない", () => {
    const found = landProblems({
      pull: { ...pull, state: "closed", base: { ref: "release" } },
      reviews: [review("問題なし")],
    });
    expect(found).toHaveLength(2);
  });

  it("S10 を番号の順の所に入れ、やり直しても1行だけにする", () => {
    const body = "- [x] S7 a：b\r\n- [x] S13 c：d\r\n\r\n作ったセッション：x";
    const step = { id: 7, session: "session_b", commit: "abcdef1234" };
    const once = withReviewStep(body, step);
    expect(once.split("\n").map((l) => l.slice(6, 9))).toEqual([
      "S7 ",
      "S10",
      "S13",
      "",
      "ョン：",
    ]);
    expect(withReviewStep(once, step)).toBe(once);
    expect(withReviewStep("- [x] S7 a：b\n\n終わり", step)).toMatch(
      /^- \[x\] S7 a：b\n- \[x\] S10 .*\n\n終わり$/,
    );
  });

  it("下書きの間の飛ばされた実行と、下書きを外す前の実行は見ない", () => {
    const run = (run_number, created_at, conclusion) => ({
      name: "PRの記録",
      run_number,
      created_at,
      conclusion,
    });
    const since = "2026-12-29T10:00:00Z";
    const old = run(1, "2026-12-29T09:00:00Z", "success");
    const skipped = run(3, "2026-12-29T10:00:02Z", "skipped");
    expect(lastRecordRun([old, skipped], since)).toBeUndefined();
    const real = run(2, "2026-12-29T10:00:01Z", null);
    expect(lastRecordRun([old, skipped, real], since)).toBe(real);
  });
});

it("「取り込む」のPRの番号は、決まった形だけを読む", () => {
  expect(pullsToTake("#587")).toEqual([587]);
  expect(pullsToTake("#1、#22")).toEqual([1, 22]);
  expect(pullsToTake("写真")).toBeUndefined();
  expect(pullsToTake("#1 --force")).toBeUndefined();
});
