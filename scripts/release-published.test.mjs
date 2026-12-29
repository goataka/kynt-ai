import { describe, expect, it } from "vitest";
import {
  decisionResult,
  japanTime,
  notesPublished,
  openTasks,
  pagePublished,
  passedCount,
  recordDone,
  retrospectiveDraft,
  viewpointsOf,
} from "./release-published.mjs";

const version = "0.10.0";
const date = "2026-12-29";

describe("公開の後の記録", () => {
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
  });

  it("判断書は、まだか空の行だけを替え、照らし合わせの結果は触らない", () => {
    const text =
      "| 公開の仕組み | まだ | |\n| 公開の判定の照らし合わせ | 対象外 | x |\n| 振り返り | まだ | |\n";
    expect(decisionResult(text, "公開の仕組み", "済み", "根拠")).toBe(
      text.replace(
        "| 公開の仕組み | まだ | |",
        "| 公開の仕組み | 済み | 根拠 |",
      ),
    );
    const done = "| 公開の仕組み | 通った | 根拠 |\n";
    expect(decisionResult(done, "公開の仕組み", "x", "y")).toBe(done);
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
