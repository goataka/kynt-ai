import { describe, expect, it } from "vitest";
import {
  alreadySent,
  candidateOf,
  dailyNotice,
  publishedNotice,
  startNotice,
  voiceOf,
  verdictNotice,
} from "./notice.mjs";

const priorities = [
  "| 要件 | 内容 | 法令 | 合計 | 出した会社や視点 |",
  "| --- | --- | --- | --- | --- |",
  "| 新-80 | 打刻修正を分かりやすく | 0 | 19 | まちかど |",
  "",
  "- **新-80**：夜勤のある会社の困りごと",
].join("\n");

describe("着手の知らせ", () => {
  it("だれの声かに、検証役の AI が演じる会社だと分かる言い方を付ける。ほかの出どころはそのまま出す", () => {
    expect(voiceOf("ひかり、あおば精密")).toBe(
      "検証役の AI（Muse）が演じる「ひかり」「あおば精密」",
    );
    expect(voiceOf("開発（#500 のレビュー、試験）、外部監査・統制")).toBe(
      "検証役の AI（Muse）が演じる「外部監査・統制」、開発（#500 のレビュー、試験）",
    );
    expect(voiceOf("介護、警備、ホテル")).toBe("介護、警備、ホテル");
  });

  it("番号から、点数、作るもの、だれの声か、理由を出す", () => {
    expect(startNotice({ number: "新-80" }, priorities)).toBe(
      "## 着手：新-80（19点）\n\n- **作るもの**：打刻修正を分かりやすく\n- **だれの声か**：検証役の AI（Muse）が演じる「まちかど」\n- **理由**：夜勤のある会社の困りごと",
    );
    expect(candidateOf(priorities, "新-8")).toBeUndefined();
    expect(() => startNotice({ number: "新-8" }, priorities)).toThrow("新-8");
  });

  it("番号が無い時は3つとも要り、改行で行を増やせない", () => {
    expect(() => startNotice({ title: "直す", who: " " }, "")).toThrow(
      "だれの困りごと、理由",
    );
    expect(
      startNotice({ title: "直\n# す", who: "上長", reason: "b" }, ""),
    ).toContain("## 着手：直 # す\n");
  });
});

describe("日次レポートの知らせ", () => {
  const report = "# 題\n\n前置き\n\n## 開発\n\n| a |\n";

  it("朝だけ、前置きを外して送り、夕方と活動の無い日は送らない", () => {
    expect(dailyNotice(report, 6)).toBe("# 題\n\n## 開発\n\n| a |\n");
    expect(dailyNotice(report, 16)).toBe("");
    expect(dailyNotice("# 題\n\n活動なし\n", 6)).toBe("");
  });
});

it("長い日次レポートは、役割ごとの件数と作業の名前にまとめ、くわしい表へのリンクを付ける", () => {
  const row = (work, status) =>
    `| 09:00から09:10 | ${work} | 目安：ツール呼び出し 約3回 | ${status} | #1 |`;
  const report = [
    "# 題",
    "",
    "## 開発",
    "",
    "| 時刻 | 作業 | トークン | 完了・未完了 | PR |",
    "| --- | --- | --- | --- | --- |",
    row("画面A", "未完了（レビュー待ち）"),
    row("画面A", "完了（#1 をマージ）"),
    row("画面B", "未完了（レビュー待ち）"),
    "",
    "## レビュー",
    "",
    "- レビューの記録：2件",
  ].join("\n");
  expect(dailyNotice(report, 7)).toContain("| 09:00から09:10 | 画面A |");
  const short = dailyNotice(report, 7, 100);
  expect(short).toContain(
    "## 開発\n作業 2件（完了 1件、未完了 1件）、ツール呼び出しの目安 約9回\n- 完了：画面A\n- 未完了：画面B",
  );
  expect(short).toContain("- レビューの記録：2件");
  expect(short).toContain("[くわしいレポート](https://github.com/goataka/");
});

describe("公開の判定の知らせ", () => {
  const report = (end) =>
    `## 公開の基準の確かめ（版 0.11.0、リリースPR #700、先頭 abc1234）\n\n| 番号 | 基準 | 結果 | 根拠 |\n| --- | --- | --- | --- |\n| 1 | lint | クリア | x |\n| 8 | 手順 | 未達 | y |\n\n${end}\n`;

  it("判定の記録がまだ無い途中の実行では送らない", () => {
    expect(
      verdictNotice(
        report("公開の判定：まだ公開しない\n- 「公開の判定」の記録が無い"),
      ),
    ).toBe("");
    expect(verdictNotice("途中で落ちた")).toBe("");
  });

  it("基準ごとの結果と、公開しない時は足りないことを出す", () => {
    const no = verdictNotice(
      report("公開の判定：まだ公開しない\n- 基準8が未達"),
    );
    expect(no).toContain("## 版 0.11.0 の公開の判定：まだ公開しない");
    expect(no).toContain("- 1 lint：クリア\n- 8 手順：未達");
    expect(no).toContain("**足りないこと**\n- 基準8が未達");
    const yes = verdictNotice(report("公開の判定：公開してよい"));
    expect(yes).toContain("：公開してよい\n");
    expect(yes).not.toContain("足りないこと");
  });
});

it("公開の完了に、時刻、件数、変わったことを出す", () => {
  const text = publishedNotice({
    version: "0.11.0",
    deployedAt: "2026-12-29T10:55:49Z",
    passed: 233,
    summary: "直した。",
    url: "https://github.com/goataka/kynt-ai",
  });
  expect(text).toContain("## 版 0.11.0（実証版 第11版）を公開しました");
  expect(text).toContain("2026-12-29 19:55");
  expect(text).toContain("233件が、すべて通った");
});

it("同じ中身の知らせは2回送らず、判定が変わったら送る", () => {
  const mark = { context: "公開の判定の知らせ", description: "公開してよい" };
  const old = { ...mark, description: "まだ公開しない" };
  const other = { context: "公開の判定", description: "公開してよい" };
  expect(alreadySent([other], mark)).toBe(false);
  expect(alreadySent([other, mark, old], mark)).toBe(true);
  expect(alreadySent([old, mark], mark)).toBe(false);
});
