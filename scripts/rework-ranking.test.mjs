import { describe, expect, it } from "vitest";
import {
  callsOf,
  estimatesOf,
  kindsOf,
  reworkLines,
  reworkOf,
  reworkSection,
  trendLine,
  weekBefore,
} from "./rework-ranking.mjs";

const review = (result, at, extra = {}) => ({
  author_association: "COLLABORATOR",
  state: "COMMENTED",
  submitted_at: at,
  body: `## レビューの記録\n- 役割：レビュー\n- 結果：${result}\n`,
  ...extra,
});
const week = { first: "2026-12-22", last: "2026-12-28" };

describe("やり直しの多い所の集計", () => {
  it("今日の前の7日を数える", () => {
    expect(weekBefore("2026-12-29")).toEqual(week);
  });

  it("本文の変更の種類で、印の付いたものだけを取り出す", () => {
    const body =
      "## 変更の種類\r\n\r\n- [x] 機能\r\n- [ ] 文書\r\n- [x] 不具合\r\n\r\n## 手順の記録\r\n\r\n- [x] S1 誰の";
    expect(kindsOf(body)).toEqual(["機能", "不具合"]);
    expect(kindsOf("本文だけ")).toEqual(["種類の記録なし"]);
    expect(kindsOf(null)).toEqual(["種類の記録なし"]);
  });

  it("差し戻しと、問題なしの後の再レビューを分けて数える。順番は付いた時刻で決める", () => {
    expect(
      reworkOf([
        review("問題なし", "2026-12-26T03:00:00Z"),
        review("直してほしい", "2026-12-26T01:00:00Z"),
        review("問題なし", "2026-12-26T02:00:00Z"),
      ]),
    ).toMatchObject({ reviews: 3, returned: 1, again: 1 });
    expect(
      reworkOf([review("問題なし", "2026-12-26T01:00:00Z")]),
    ).toMatchObject({
      reviews: 1,
      returned: 0,
      again: 0,
    });
  });

  it("差し戻しの理由を、レビューの記録に書いた種類ごとに数え、書いていないものと決めた言葉でないものも分ける", () => {
    const { reasons } = reworkOf([
      review("直してほしい\n- 理由：確かめの落ち", "2026-12-26T01:00:00Z"),
      review("直してほしい\n- 理由：なんとなく", "2026-12-26T02:00:00Z"),
      review("直してほしい", "2026-12-26T03:00:00Z"),
      review("問題なし", "2026-12-26T04:00:00Z"),
    ]);
    expect(reasons).toEqual(["確かめの落ち", "書いていない", "書いていない"]);
    const pr = {
      number: 1,
      title: "x",
      kinds: ["機能"],
      reviews: 4,
      returned: 3,
      again: 0,
      reasons,
    };
    expect(reworkLines([pr], [], week).join("\n")).toContain(
      "差し戻しの理由：書いていない 2回、確かめの落ち 1回",
    );
  });

  it("マージ1件あたりの先週の値、基準、差を1行で出す", () => {
    const pr = (returned, again) => ({ returned, again });
    expect(trendLine([pr(1, 0), pr(0, 1), pr(0, 1), pr(0, 1)])).toBe(
      "- **マージ1件あたり**：差し戻し 0.25回（基準 0.53回、差 -0.28回）、再レビュー 0.75回（基準 0.46回、差 +0.29回）",
    );
    expect(trendLine([])).toContain("比べない");
  });

  it("外の人のレビュー、取り消したレビュー、記録でないコメントは数えない", () => {
    const at = "2026-12-26T01:00:00Z";
    expect(
      reworkOf([
        review("直してほしい", at, { author_association: "NONE" }),
        review("直してほしい", at, { state: "DISMISSED" }),
        review("直してほしい", at, { body: "気づき" }),
      ]),
    ).toMatchObject({ reviews: 0, returned: 0, again: 0 });
  });

  it("目安の欄からツール呼び出しの数を読み、期間の外と、書いていない行は入れない", () => {
    expect(callsOf("目安：ツール呼び出し 約16回")).toBe(16);
    expect(callsOf("-")).toBeUndefined();
    const row = (day, estimate) =>
      `| ${day} | 10:00 | 10:10 | 直し | 作成 | - | ${estimate} | #5 | 完了 |`;
    expect(
      estimatesOf(
        [
          row("2026-12-21", "目安：ツール呼び出し 約9回"),
          row("2026-12-22", "目安：ツール呼び出し 約8回"),
          row("2026-12-28", "目安：ツール呼び出し 約7回"),
          row("2026-12-29", "目安：ツール呼び出し 約6回"),
          row("2026-12-23", "-"),
        ],
        week,
      ),
    ).toEqual([
      { work: "直し", calls: 8, pr: "#5" },
      { work: "直し", calls: 7, pr: "#5" },
    ]);
  });

  it("多い順に上位3件だけを出し、実測と推定を分けて書く", () => {
    const pr = (number, kinds, returned, again) => ({
      number,
      title: `直し${number}`,
      kinds,
      reviews: 1 + returned + again,
      returned,
      again,
    });
    const text = reworkLines(
      [
        pr(1, ["文書"], 0, 0),
        pr(2, ["機能"], 1, 0),
        pr(3, ["機能", "不具合"], 2, 2),
        pr(4, ["機能"], 0, 1),
        pr(5, ["設定"], 3, 0),
      ],
      [
        { work: "小", calls: 5, pr: "" },
        { work: "大", calls: 40, pr: "#3" },
      ],
      week,
    ).join("\n");
    expect(text).toContain(
      "**実測（GitHub の記録）**：マージ 5件、レビュー 14回、差し戻し 6回、問題なしの後の再レビュー 3回",
    );
    expect(text).toContain(
      "機能：3件で、差し戻し 3回、再レビュー 3回（1件あたり 2.0回）",
    );
    expect(text.indexOf("#3 直し3")).toBeLessThan(text.indexOf("#5 直し5"));
    // やり直しの無いPRと、4番目より後は出さない
    expect(text).not.toContain("#1 直し1");
    expect(text).not.toContain("#4 直し4");
    expect(text).not.toContain("文書：");
    expect(text).toContain("**推定（作業した側が書いた目安）**");
    expect(text.indexOf("大：約40回（#3）")).toBeLessThan(
      text.indexOf("小：約5回"),
    );
  });

  it("期間の中にマージしたPRだけのレビューを読み、古いPRが出たら次のページを読まない", () => {
    const calls = [];
    const page = Array.from({ length: 100 }, (_, i) => ({
      number: 100 - i,
      title: "t",
      body: "## 変更の種類\n\n- [x] 文書\n",
      head: { ref: `b${i}` },
      merged_at: i === 0 ? "2026-12-27T00:00:00Z" : "2026-12-10T00:00:00Z",
      updated_at: i === 0 ? "2026-12-27T00:00:00Z" : "2026-12-10T00:00:00Z",
    }));
    const gh = (path) => {
      calls.push(path);
      return path.includes("/reviews")
        ? [review("問題なし", "2026-12-27T00:00:00Z")]
        : page;
    };
    const text = reworkSection(gh, "o/r", "2026-12-29").join("\n");
    expect(calls.filter((c) => c.includes("/reviews"))).toEqual([
      "repos/o/r/pulls/100/reviews?per_page=100",
    ]);
    expect(calls.length).toBe(2);
    expect(text).toContain("マージ 1件、レビュー 1回");
  });
});
