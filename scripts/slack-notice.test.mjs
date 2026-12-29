import { describe, expect, it, vi } from "vitest";
import { inline, messagesOf, send, toSlackLines } from "./slack-notice.mjs";

// 架空の URL。秘密の確かめが本物と見分けられないので、分けて書く
const url = ["https://hooks.slack.com/services", "T000", "B000", "XXXX"].join(
  "/",
);

describe("Slack への知らせの文", () => {
  it("外の文字列で、全員の呼び出し、人の呼び出し、偽のリンクを作れない", () => {
    expect(inline("<!channel> <@U123> <https://bad.example|安全>")).toBe(
      "&lt;!channel&gt; &lt;@U123&gt; &lt;https://bad.example|安全&gt;",
    );
    expect(inline("[安全](https://bad.example/x) [a](javascript:alert)")).toBe(
      "安全 a",
    );
    expect(inline("[<!here>](https://github.com/goataka/kynt-ai)")).toBe(
      "<https://github.com/goataka/kynt-ai|&lt;!here&gt;>",
    );
    expect(inline("\u00000\u0000 #5")).toBe(
      "0 <https://github.com/goataka/kynt-ai/pull/5|#5>",
    );
  });

  it("見出しは太字、表は見出しを除いた箇条書き、PRの番号はリンクにする", () => {
    expect(
      toSlackLines(
        "# 題 **太**\n\n| 時刻 | 作業 | PR |\n| --- | --- | --- |\n| 10:00 | 直す | #12 |\n- **a**：b",
      ),
    ).toEqual([
      "*題 太*",
      "",
      "• 10:00｜直す｜<https://github.com/goataka/kynt-ai/pull/12|#12>",
      "• *a*：b",
    ]);
  });

  it("長い文は行の切れ目で分け、1行も落とさない", () => {
    const lines = Array.from({ length: 300 }, (_, i) => `${i} 行目の作業の文`);
    const messages = messagesOf(lines.join("\n"), 500);
    expect(messages.length).toBeGreaterThan(5);
    expect(messages.every((m) => m.length <= 500)).toBe(true);
    expect(messages.join("\n").split("\n")).toEqual(lines);
  });
});

describe("Slack へ送る", () => {
  it("設定が無い時は、送らずに成功で終わる", async () => {
    const post = vi.fn();
    const log = vi.fn();
    expect(await send(["a"], { url: "", post, log })).toBe(false);
    expect(post).not.toHaveBeenCalled();
    expect(log.mock.calls.join()).toContain("送らない");
  });

  it("送れない時は止まり、URL を文に出さない", async () => {
    const log = vi.fn();
    const failures = [
      async () => ({ status: 404 }),
      async () => {
        throw new Error(`fetch failed ${url}`);
      },
    ];
    for (const post of failures) {
      const error = await send(["a"], { url, post, log }).catch((e) => e);
      expect(error.message).toContain("送れませんでした");
      expect(error.message + log.mock.calls.join()).not.toContain("hooks");
    }
    const wrong = await send(["a"], {
      url: "https://bad.example/services/x",
      post: vi.fn(),
      log,
    }).catch((e) => e);
    expect(wrong.message).not.toContain("bad.example");
  });

  it("呼び出しを解釈しない形で、順に送る", async () => {
    const post = vi.fn(async () => ({ status: 200 }));
    const wait = vi.fn(async () => undefined);
    // 貼り付けで付いた改行は除いて送る
    expect(
      await send(["a", "b"], { url: `${url}\n`, post, log: vi.fn(), wait }),
    ).toBe(true);
    expect(wait).toHaveBeenCalledTimes(1);
    expect(post.mock.calls.map(([to]) => to)).toEqual([url, url]);
    expect(post.mock.calls.map(([, o]) => JSON.parse(o.body))).toMatchObject([
      { text: "a", parse: "none", link_names: false },
      { text: "b" },
    ]);
  });
});
