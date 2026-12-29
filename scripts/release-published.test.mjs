import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  decidedBy,
  decisionResult,
  failedCount,
  japanTime,
  notesPublished,
  openTasks,
  pagePublished,
  passedCount,
  recordDone,
  retrospectiveDraft,
  retrospectivePath,
  viewpointsOf,
} from "./release-published.mjs";

const version = "0.10.0";
const date = "2026-12-29";

describe("公開の後の記録", () => {
  it("kynt-ai-team の固定した版の観点リストから、振り返りの観点を全部読める", () => {
    const text = readFileSync(retrospectivePath, "utf8");
    const ids = new Set(text.match(/^\| RV-\d+/gm));
    expect(ids.size).toBeGreaterThan(10);
    expect(viewpointsOf(text)).toHaveLength(ids.size);
  });

  it("日本の時刻にし、日をまたぐ", () => {
    expect(japanTime("2026-12-28T15:05:59Z")).toBe("2026-12-29 00:05");
  });

  it("リリースノートは、この版の節の状態だけを公開済みにする", () => {
    const section = (n) =>
      `## 実証版 第${n}版\n\n- **版**：0.${n}.0\n- **状態**：公開の判断待ち\n`;
    const text = notesPublished(`${section(11)}\n${section(10)}`, {
      version,
      date,
      pr: 617,
    });
    expect(text).toBe(
      `${section(11)}\n${section(10).replace("公開の判断待ち", "公開済み（2026-12-29、リリースPR #617）")}`,
    );
  });

  it("もう公開済みの版と、無い版では止まる", () => {
    const text = "## 実証版 第10版\n\n- **状態**：公開済み（2026-12-29）\n";
    const facts = { version, date, pr: 617 };
    expect(() => notesPublished(text, facts)).toThrow("公開の判断待ち");
    expect(() => notesPublished("## 実証版 第1版\n", facts)).toThrow("第10版");
  });

  it("リリース情報のページに、日付と公開の知らせを入れる", () => {
    const page = [
      '<dt>第10版<span class="small">（公開の判断待ち）</span></dt>',
      '<h2 id="history-heading">更新の履歴</h2>',
      "          <dl>",
      "            <div>",
      "              <dt>2026年12月28日</dt>",
      "              <dd>前</dd>",
      "            </div>",
      "          </dl>",
    ].join("\n");
    const text = pagePublished(page, { version, date });
    expect(text).toContain(
      '<dt>第10版<span class="small">（2026年12月29日）</span></dt>',
    );
    expect(
      text.indexOf("実証版 第10版（0.10.0）を公開しました"),
    ).toBeGreaterThan(text.indexOf("2026年12月28日"));
  });

  it("実行の記録は、まだと途中の行だけを済みにし、済みの行は変えない", () => {
    const row = { at: "t", role: "r", result: "$1 件", evidence: "e" };
    expect(
      recordDone("| RP-15 | 公開 | まだ | | 運用 | | |\n", "RP-15", row),
    ).toBe("| RP-15 | 公開 | 済み | t | r | $1 件 | e |\n");
    const done = "| RP-13 | レビュー | 済み | 1 | a | b | c |\n";
    expect(recordDone(done, "RP-13", row)).toBe(done);
    expect(() => recordDone(done, "RP-15", row)).toThrow("RP-15");
  });

  it("判断書は、6の節のまだの行だけを替え、行が無ければ止まる", () => {
    const three = "| 公開の仕組み | 公開の後 | 3の表 | x |\n";
    const six = (row) => `${three}\n## 6. 公開の後の結果\n\n${row}\n`;
    const text = six("| 公開の仕組み | まだ | |");
    expect(decisionResult(text, "公開の仕組み", "済み", "根拠")).toBe(
      six("| 公開の仕組み | 済み | 根拠 |"),
    );
    const done = six("| 公開の仕組み | 通った | 根拠 |");
    expect(decisionResult(done, "公開の仕組み", "x", "y")).toBe(done);
    expect(() => decisionResult(three, "公開の仕組み", "x", "y")).toThrow("6");
  });

  it("公開を決めたものが見つからない時は、起きたことにしない", () => {
    const headSha = "b58eeb7c816fa65f60172874c8a36512becf4cef";
    const by = (reviews) =>
      decidedBy({ reviews, owner: "goataka", headSha, pr: 617 });
    const verdict = (result, sha = "b58eeb7") => ({
      user: { login: "goabot" },
      author_association: "COLLABORATOR",
      state: "COMMENTED",
      submitted_at: "2026-12-29T10:00:00Z",
      commit_id: headSha,
      body: `## 公開の判定\n\n- 役割：レビュー\n- レビューしたセッション：session_x\n- 見たコミット：${sha}\n- 11 重い不具合：クリア\n- 12 検証の結果：クリア\n- 14 費用：クリア\n- 結果：${result}`,
    });
    expect(by([])).toBeUndefined();
    expect(by([verdict("公開しない")])).toBeUndefined();
    expect(by([verdict("公開してよい", "1234567")])).toBeUndefined();
    expect(by([verdict("公開してよい")])).toMatchObject({ approved: false });
    const approve = {
      user: { login: "goataka" },
      author_association: "OWNER",
      state: "APPROVED",
      submitted_at: "2026-12-29T10:51:26Z",
      commit_id: headSha,
      body: "",
    };
    expect(by([approve])).toEqual({
      approved: true,
      text: "オーナーが #617 を Approve した（2026-12-29 19:51）",
    });
  });

  it("落ちた件数は、全部の台の分を足す", () => {
    expect(
      failedCount(["  5 failed\n  66 passed", "11 failed", "78 passed"]),
    ).toBe(16);
  });

  it("E2E の件数は、1台でも読めなければ数えない", () => {
    expect(passedCount(["  78 passed (2m)", "x\n 89 passed"])).toBe(167);
    expect(passedCount(["  78 passed", "途中で切れた"])).toBeUndefined();
    expect(passedCount([])).toBeUndefined();
  });

  it("振り返りの下書きに、観点、数字、残ったタスクを入れ、読んで決める所を残す", () => {
    const tasks = openTasks(
      "| RT-26 | 確かめる | 品質 | 直す | 済み（#562） |\n| RT-28 | 撮り直す | デザイン | 次 | 未着手 |\n",
    );
    expect(tasks).toEqual([["RT-28", "撮り直す"]]);
    const viewpoints = viewpointsOf("| RV-02 | 品質とテスト | 品質 | x |\n");
    const text = retrospectiveDraft({
      version,
      previous: "0.9.0",
      date,
      viewpoints,
      tasks,
      facts: { "RV-02": "216件通った" },
    });
    expect(text).toContain(
      "| RV-02 品質とテスト | 216件通った。（書く） | （書く） | （書く） |",
    );
    expect(text).toContain("RT-28（撮り直す）");
  });
});
