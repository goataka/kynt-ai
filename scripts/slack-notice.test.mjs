import { describe, expect, it, vi } from "vitest";
import {
  dailyNotice,
  publishedNotice,
  startNotice,
  verdictNotice,
} from "./notice.mjs";
import { shortReport } from "kynt-ai-team/scripts/parts.mjs";
import { inline, messagesOf, send } from "./slack-notice.mjs";

// 架空の URL。秘密の確かめが本物と見分けられないので、分けて書く
const url = ["https://hooks.slack.com/services", "T000", "B000", "XXXX"].join(
  "/",
);
const message = (text) => ({ text, blocks: [{ type: "rich_text" }] });

const text = (value, style) => ({
  type: "text",
  text: value,
  ...(style ? { style } : {}),
});
const bold = { bold: true };
/** 知らせのすべての部品を、順に1列に並べる */
const elementsOf = (messages) =>
  messages
    .flatMap((m) => m.blocks)
    .flatMap((b) => b.elements)
    .flatMap((e) => (e.type === "rich_text_list" ? e.elements : [e]))
    .flatMap((section) => section.elements);

describe("Slack への知らせの文", () => {
  it("太字の後に全角の記号や文字が続いても、記号の * を出さずに太字にする（D-092）", () => {
    for (const next of ["：", "、", "（", "」", "は", "。", " ", ""])
      expect(inline(`**結果**${next}`)).toEqual([
        text("結果", bold),
        ...(next ? [text(next)] : []),
      ]);
    expect(inline("前**結果**後**理由**")).toEqual([
      text("前"),
      text("結果", bold),
      text("後"),
      text("理由", bold),
    ]);
    expect(inline("**[表](https://github.com/goataka/x)**と`pnpm`")).toEqual([
      {
        type: "link",
        url: "https://github.com/goataka/x",
        text: "表",
        style: bold,
      },
      text("と"),
      text("pnpm", { code: true }),
    ]);
  });

  it("実際の知らせの形すべてで、太字の記号が文に残らない", () => {
    const notices = [
      startNotice({ title: "直す（D-092）", who: "オーナー", reason: "崩れ" }),
      startNotice(
        { number: "新-1" },
        "| 要件 | 内容 | 合計 | 出した会社や視点 |\n| 新-1 | 直す | 9 | 開発 |\n- **新-1**：理由",
      ),
      verdictNotice(
        "（版 1.0.0、リリースPR #1、先頭 abc1234）\n| 1 | lint | 未達 | x |\n\n公開の判定：まだ公開しない\n- 基準1が未達",
      ),
      publishedNotice({
        version: "0.12.0",
        deployedAt: "2026-12-30T07:42:00Z",
        passed: 275,
        summary: "差し戻しで伝えられる",
        url: "https://github.com/goataka/kynt-ai",
      }),
      shortReport(
        "# 部品の判定（kynt-ai、a → b）\n\n- **結果**：すべて満たす\n",
        "https://github.com/goataka/kynt-ai/blob/reports/x.md",
      ),
      dailyNotice(
        "# 題\n\n## 開発\n\n| 時刻 | 作業 |\n| --- | --- |\n| 1 | **a**：b |\n",
        6,
      ),
    ];
    for (const notice of notices) {
      expect(notice.trim()).not.toBe("");
      const messages = messagesOf(notice);
      const elements = elementsOf(messages);
      expect(elements.length).toBeGreaterThan(1);
      expect(elements.some((e) => e.style?.bold)).toBe(true);
      expect(elements.map((e) => e.text).join("")).not.toContain("*");
      expect(messages.map((m) => m.text).join("")).not.toContain("*");
    }
  });

  it("外の文字列で、全員の呼び出し、人の呼び出し、偽のリンクを作れない", () => {
    const attacks = [
      "<!channel> <@U123> <https://bad.example|安全>",
      "[安全](https://bad.example/x) [a](javascript:alert)",
      "[<!here>](https://github.com/goataka/kynt-ai)",
      "**<!channel>** `<@U123>` [](https://bad.example/x)",
      "[x](https://github.com/goataka/kynt-ai|<!channel>)",
      "[x](https://github.com/goataka/../evil/x)",
      "[x](https://github.com/goataka/%2e%2e/evil/x)",
      "[x](https://github.com/goataka/a/%2E./../evil/x)",
      "[x](https://goataka.github.io\\@bad.example/x) [x](https://)",
    ];
    for (const attack of attacks) {
      const messages = messagesOf(`## ${attack}\n\n- ${attack}\n| ${attack} |`);
      for (const element of elementsOf(messages)) {
        // user、usergroup、broadcast などの部品は、呼び出しになる
        expect(["text", "link"]).toContain(element.type);
        expect(element.text).not.toBe("");
        // 開く時に読み替えても同じ所へ行き、許した所の中にある
        if (element.type === "link") {
          expect(new URL(element.url).href).toBe(element.url);
          expect(element.url).toMatch(
            /^https:\/\/(github\.com\/goataka|goataka\.github\.io)\//,
          );
        }
      }
      expect(messages[0].text).not.toMatch(/[<>]/);
    }
    for (const url of [
      "https://bad.example/x",
      "https://github.com/goataka/../evil/x",
      "https://github.com/goataka/%2e%2e/evil/x",
    ])
      expect(inline(`[安全](${url})`)).toEqual([text("安全")]);
  });

  it("番号の前にリポジトリの名前があれば、そのリポジトリのPRへつなぐ（D-102）", () => {
    const linksOf = (value) =>
      inline(value)
        .filter((element) => element.type === "link")
        .map((element) => [element.text, element.url]);
    const github = "https://github.com/goataka";
    expect(
      linksOf(
        "#1 kynt-ai-team#2 kynt-ai-team の #3 kynt-ai の #4 kynt-ai#5、#6 kynt-ai-team #7",
      ),
    ).toEqual([
      ["#1", `${github}/kynt-ai/pull/1`],
      ["kynt-ai-team#2", `${github}/kynt-ai-team/pull/2`],
      ["kynt-ai-team の #3", `${github}/kynt-ai-team/pull/3`],
      ["kynt-ai の #4", `${github}/kynt-ai/pull/4`],
      ["kynt-ai#5", `${github}/kynt-ai/pull/5`],
      ["#6", `${github}/kynt-ai/pull/6`],
      ["kynt-ai-team #7", `${github}/kynt-ai-team/pull/7`],
    ]);
    // 知らない名前のリポジトリは、番号だけをつながない
    expect(linksOf("other#7 other-kynt-ai#8 x/kynt-ai#9")).toEqual([]);
  });

  it("見出しは太字、表は見出しを除いた箇条書き、PRの番号はリンクにする", () => {
    const pull = {
      type: "link",
      url: "https://github.com/goataka/kynt-ai/pull/12",
      text: "#12",
    };
    expect(
      messagesOf(
        "# 題 **太**\n\n| 時刻 | 作業 | PR |\n| --- | --- | --- |\n| 10:00 | 直す | #12 |\n- **a**：b\n  - 中\n\n終わり",
      ),
    ).toEqual([
      {
        text: "題 太\n• 10:00｜直す｜#12\n• a：b\n  • 中\n\n終わり",
        blocks: [
          {
            type: "rich_text",
            elements: [
              { type: "rich_text_section", elements: [text("題 太", bold)] },
              {
                type: "rich_text_list",
                style: "bullet",
                indent: 0,
                elements: [
                  {
                    type: "rich_text_section",
                    elements: [text("10:00｜直す｜"), pull],
                  },
                  {
                    type: "rich_text_section",
                    elements: [text("a", bold), text("：b")],
                  },
                ],
              },
              {
                type: "rich_text_list",
                style: "bullet",
                indent: 1,
                elements: [
                  { type: "rich_text_section", elements: [text("中")] },
                ],
              },
            ],
          },
          {
            type: "rich_text",
            elements: [
              { type: "rich_text_section", elements: [text("終わり")] },
            ],
          },
        ],
      },
    ]);
  });

  it("長い文は行の切れ目で分け、1行も落とさない", () => {
    const lines = Array.from({ length: 300 }, (_, i) => `${i} 行目の作業の文`);
    const messages = messagesOf(lines.join("\n"), 500);
    expect(messages.length).toBeGreaterThan(5);
    expect(messages.every((m) => m.text.length <= 500)).toBe(true);
    expect(messages.flatMap((m) => m.text.split("\n"))).toEqual(lines);
  });

  it("分ける時は、見出しと中身を離さず、1通のブロックを50個までにする", () => {
    const sections = Array.from(
      { length: 120 },
      (_, i) => `## 役割${i}\n\n- 作業${i}\n`,
    );
    const messages = messagesOf(sections.join("\n"), 1000);
    expect(messages.every((m) => m.blocks.length <= 50)).toBe(true);
    expect(messages.every((m) => m.text.startsWith("役割"))).toBe(true);
    expect(messages.map((m) => m.text).join("\n\n")).toBe(
      sections.map((_, i) => `役割${i}\n• 作業${i}`).join("\n\n"),
    );
    expect(messagesOf(sections.join("\n"), 9000).length).toBe(3);
  });

  it("短い行の続く長い一覧でも、1通の大きさを Slack の上限に収め、1行も落とさない", () => {
    const works = Array.from({ length: 600 }, (_, i) => `- 完了：作業${i}`);
    const roles = ["開発", "品質", "計画"].map((role, i) =>
      [`## ${role}`, ...works.slice(i * 200, i * 200 + 200)].join("\n"),
    );
    const messages = messagesOf(roles.join("\n\n"));
    // 15,561字で通り、17,694字で断られた報告がある
    for (const { blocks } of messages)
      expect(JSON.stringify(blocks).length).toBeLessThanOrEqual(12_000);
    const lines = messages.flatMap((m) => m.text.split("\n")).filter(Boolean);
    expect(lines.filter((line) => line.startsWith("•"))).toEqual(
      works.map((work) => work.replace("- ", "• ")),
    );
  });

  it("長すぎる1行は、収まる所で切って「…」を付け、リンクの行き先は壊さない", () => {
    const [message, ...rest] = messagesOf(
      `- ${"あ".repeat(92)} #12 ${"い".repeat(50)}`,
      100,
    );
    expect(rest).toEqual([]);
    expect(message.text).toBe(`• ${"あ".repeat(92)} #12 …`);
    expect(elementsOf([message])[1]).toMatchObject({
      type: "link",
      url: "https://github.com/goataka/kynt-ai/pull/12",
    });
    const long = messagesOf(`- **理由**：${"う".repeat(5000)}`)[0].text;
    expect(long).toHaveLength(3500);
    expect(messagesOf("😀".repeat(80), 100)[0].text).toBe(
      `${"😀".repeat(49)}…`,
    );
  });

  it("リンクばかりの長い1行も、1通の大きさに収める", () => {
    const line = Array.from({ length: 500 }, (_, i) => `#${i}`).join(" ");
    const [{ blocks, text: shown }] = messagesOf(line);
    expect(JSON.stringify(blocks).length).toBeLessThanOrEqual(12_000);
    expect(shown.startsWith("#0 #1 #2")).toBe(true);
    expect(shown.endsWith("…")).toBe(true);
  });

  it("中身の無い行だけの文からは、何も送らない", () => {
    expect(messagesOf("\n\n[](https://bad.example/x)\n| | |\n")).toEqual([]);
  });
});

describe("Slack へ送る", () => {
  it("設定が無い時は、送らずに成功で終わる", async () => {
    const post = vi.fn();
    const log = vi.fn();
    expect(await send([message("a")], { url: "", post, log })).toBe(false);
    expect(post).not.toHaveBeenCalled();
    expect(log.mock.calls.join()).toContain("送らない");
  });

  it("送れない時は止まり、URL を文に出さない", async () => {
    const log = vi.fn();
    const failures = [
      async () => ({ status: 404, text: async () => `no ${url}` }),
      async () => {
        throw new Error(`fetch failed ${url}`);
      },
    ];
    for (const post of failures) {
      const error = await send([message("a")], { url, post, log }).catch(
        (e) => e,
      );
      expect(error.message).toContain("送れませんでした");
      expect(error.message + log.mock.calls.join()).not.toContain("hooks");
    }
    const wrong = await send([message("a")], {
      url: "https://bad.example/services/x",
      post: vi.fn(),
      log,
    }).catch((e) => e);
    expect(wrong.message).not.toContain("bad.example");
  });

  it("Slack が中身を断った時は、わけを出す", async () => {
    const post = async () => ({
      status: 400,
      text: async () => "invalid_blocks",
    });
    await expect(
      send([message("a")], { url, post, log: vi.fn() }),
    ).rejects.toThrow("400、invalid_blocks");
  });

  it("呼び出しを解釈しない形で、順に送る", async () => {
    const post = vi.fn(async () => ({ status: 200 }));
    const wait = vi.fn(async () => undefined);
    // 貼り付けで付いた改行は除いて送る
    expect(
      await send([message("a"), message("b")], {
        url: `${url}\n`,
        post,
        log: vi.fn(),
        wait,
      }),
    ).toBe(true);
    expect(wait).toHaveBeenCalledTimes(1);
    expect(post.mock.calls.map(([to]) => to)).toEqual([url, url]);
    expect(post.mock.calls.map(([, o]) => JSON.parse(o.body))).toMatchObject([
      { ...message("a"), parse: "none", link_names: false, mrkdwn: false },
      { text: "b" },
    ]);
  });
});
