// オーナーへの知らせを Slack に送る（.github/workflows/notice.yml が main の上で動かす）
// 使い方：SLACK_WEBHOOK_URL=… node scripts/slack-notice.mjs <Markdown のファイル>
// 文は、記録とPRから決まった処理で作った Markdown を、Slack の書き方に直すだけ。AIは書かない
// 出どころ：オーナーの指示（2026-12-29 19:56）「私への通知はGHAを利用して、Slackでも良いです。」
import { appendFileSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ownerUrl = "https://github.com/goataka";
const thisRepository = "kynt-ai";
const allowedLink =
  /^https:\/\/(github\.com\/goataka\/|goataka\.github\.io\/)[^\s<>|]*$/;

/** Slack の制御の文字を逃がす。通知に出る文（text）だけに使う */
export const escapeSlack = (text) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

const textElement = (text, style) => ({
  type: "text",
  text,
  ...(style ? { style } : {}),
});
const linkElement = (url, text, style) => ({
  type: "link",
  url,
  text,
  ...(style ? { style } : {}),
});

/**
 * 許した所へのリンクなら、開く時と同じに読み替えた URL。ほかは undefined
 * 読み替える前の文字で見ると、`/goataka/../別の名前/` が通る
 */
function allowedUrl(url) {
  const href = URL.parse(url)?.href ?? "";
  return allowedLink.test(href) ? href : undefined;
}

const plainLabel = (label) => label.replaceAll(/\*\*|`/g, "");

/**
 * 1行の中のリンク、PRの番号、太字、コードを、Slack の rich_text の部品に分ける
 * 太字は `*` で囲む書き方でなく、部品の style で指定する。`*項目*：` のように全角の記号が続くと、`*` のまま出るため（D-092）
 * 番号の前に「kynt-ai-team」「kynt-ai-team の 」「kynt-ai-team 」のどれかがあれば、そのリポジトリのPRへつなぐ（D-102）
 * 外の文字列は text の部品にしか入らないので、呼び出し（<!channel>、<@人>）にならない。リンクはこのリポジトリとサイトのものだけを残し、ほかは文だけにする
 */
export function inline(text, alwaysBold = false) {
  const tokens =
    /\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]*)\]\(([^)\s]*)\)|(?<![\w/-])(?:(kynt-ai(?:-team)?)(?: の | )?)?#(\d+)\b/g;
  const style = alwaysBold ? { bold: true } : undefined;
  const elements = [];
  const addText = (value) => {
    if (value) elements.push(textElement(value, style));
  };
  let last = 0;
  for (const match of text.matchAll(tokens)) {
    const [whole, bold, code, label, url, repository, number] = match;
    addText(text.slice(last, match.index));
    last = match.index + whole.length;
    if (bold) elements.push(...inline(bold, true));
    else if (code) elements.push(textElement(code, { ...style, code: true }));
    else if (number)
      elements.push(
        linkElement(
          `${ownerUrl}/${repository ?? thisRepository}/pull/${number}`,
          whole,
          style,
        ),
      );
    else if (allowedUrl(url))
      elements.push(
        linkElement(allowedUrl(url), plainLabel(label) || url, style),
      );
    else addText(plainLabel(label));
  }
  addText(text.slice(last));
  return elements;
}

const cellsOf = (line) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((cell) => cell.trim());

const isTableRule = (line = "") => /^\s*\|[\s|:-]+\|?\s*$/.test(line);

/** Markdown を、見出し、箇条書き、文、空行の行に分ける。表は1行ずつの箇条書きにする（見出しの行は出さない） */
export function linesOf(markdown) {
  const lines = markdown.replaceAll("\r", "").split("\n");
  const parsed = lines.flatMap((line, i) => {
    if (!line.trim()) return [{ kind: "blank" }];
    const heading = /^#{1,6} (.+)$/.exec(line);
    if (heading)
      return [
        {
          kind: "heading",
          elements: inline(heading[1].replaceAll("**", ""), true),
        },
      ];
    if (/^\s*\|/.test(line)) {
      if (isTableRule(line) || isTableRule(lines[i + 1])) return [];
      const row = cellsOf(line).filter(Boolean).join("｜");
      return [{ kind: "item", indent: 0, elements: inline(row) }];
    }
    const item = /^(\s*)- (.+)$/.exec(line);
    if (item)
      return [
        {
          kind: "item",
          // Slack の字下げは8段まで
          indent: Math.min(Math.floor(item[1].length / 2), 8),
          elements: inline(item[2]),
        },
      ];
    return [{ kind: "text", elements: inline(line) }];
  });
  // 中身の無い部品は、Slack が断る
  return parsed.filter((line) => line.kind === "blank" || line.elements.length);
}

/** 見出しと、空行で区切ったまとまりに分ける。見出しのすぐ後の空行は、まとまりを分けない */
function sectionsOf(lines) {
  const sections = [];
  let current;
  for (const line of lines) {
    if (line.kind === "blank") {
      if (current?.at(-1).kind !== "heading") current = undefined;
      continue;
    }
    if (!current || line.kind === "heading") {
      current = [];
      sections.push(current);
    }
    current.push(line);
  }
  return sections;
}

/** 1つのまとまりを、Slack の rich_text のブロックにする */
function blockOf(section) {
  const elements = [];
  for (const line of section) {
    const content = { type: "rich_text_section", elements: line.elements };
    if (line.kind !== "item") {
      elements.push(content);
      continue;
    }
    const list = elements.at(-1);
    if (list?.type === "rich_text_list" && list.indent === line.indent)
      list.elements.push(content);
    else
      elements.push({
        type: "rich_text_list",
        style: "bullet",
        indent: line.indent,
        elements: [content],
      });
  }
  return { type: "rich_text", elements };
}

const plainOf = (line) =>
  `${line.kind === "item" ? `${"  ".repeat(line.indent)}• ` : ""}${line.elements.map((e) => e.text).join("")}`;

/** 通知と、画面の読み上げに使われる文。飾りの記号を入れない */
const fallbackOf = (sections) =>
  escapeSlack(
    sections.map((section) => section.map(plainOf).join("\n")).join("\n\n"),
  );

const messageOf = (sections) => ({
  text: fallbackOf(sections),
  blocks: sections.map(blockOf),
});

/**
 * Slack の1通の上限。ブロックは50個まで。ブロック全体の大きさにも上限があり、超えると断られる（msg_blocks_too_long）
 * 大きさの上限は公式の説明に無い。JSON が15,561字で通り、17,694字で断られた報告があるので、余りを見て決めた（slackapi/bolt-js の #2867）
 */
const maxBlocks = 50;
const maxBlocksJson = 12_000;

function fits(sections, limit) {
  const { text, blocks } = messageOf(sections);
  return (
    text.length <= limit &&
    blocks.length <= maxBlocks &&
    JSON.stringify(blocks).length <= maxBlocksJson
  );
}

/** 条件に合う、いちばん長い前の部分。絵文字の途中では切らない */
function longestStart(text, isShort) {
  let [short, long] = [0, text.length];
  while (short < long) {
    const middle = Math.ceil((short + long) / 2);
    if (isShort(text.slice(0, middle))) short = middle;
    else long = middle - 1;
  }
  return text.slice(0, short).replace(/[\uD800-\uDBFF]$/, "");
}

/** 1行だけで1通に収まらない時は、収まる所で切って「…」を付ける */
function cut(line, limit) {
  if (fits([[line]], limit)) return line;
  const kept = [];
  const endedWith = (element) => ({
    ...line,
    elements: [...kept, element, textElement("…")],
  });
  for (const element of line.elements) {
    if (fits([[endedWith(element)]], limit)) {
      kept.push(element);
      continue;
    }
    const text = longestStart(element.text, (start) =>
      fits([[endedWith({ ...element, text: start })]], limit),
    );
    if (text) kept.push({ ...element, text });
    break;
  }
  return { ...line, elements: [...kept, textElement("…")] };
}

/** 1通に収まらないまとまりを、行の切れ目で分ける */
function splitSection(section, limit) {
  const parts = [];
  for (const line of section.map((line) => cut(line, limit))) {
    const last = parts.at(-1);
    if (last && fits([[...last, line]], limit)) last.push(line);
    else parts.push([line]);
  }
  return parts;
}

/** 1通が長すぎないように、まとまりの切れ目で分ける。1つで長すぎるまとまりだけは、行の切れ目で分ける */
export function messagesOf(markdown, limit = 3500) {
  const messages = [];
  for (const section of sectionsOf(linesOf(markdown)))
    for (const part of splitSection(section, limit)) {
      const last = messages.at(-1);
      if (last && fits([...last, part], limit)) last.push(part);
      else messages.push([part]);
    }
  return messages.map(messageOf);
}

/** Slack が断ったわけ（invalid_blocks など）。URL などが混ざらないよう、英字だけの短い言葉の時だけ出す */
async function reasonOf(response) {
  const reason = await response.text();
  return /^[a-z_]{1,40}$/.test(reason) ? `、${reason}` : "";
}

/** 設定が無ければ送らずに終える。送れない時は止まる。URL は、どの文にも出さない */
export async function send(
  messages,
  {
    url: given,
    post = fetch,
    log = console.log,
    // Slack は、続けて送ると断ることがある（1秒に1通まで）
    wait = () => new Promise((resolve) => setTimeout(resolve, 1200)),
  },
) {
  // 画面で貼り付けた時に付く、前後の空白と改行を除く
  const url = given?.trim();
  if (!url) {
    log("::notice::Slack の設定（SLACK_WEBHOOK_URL）が無いので、送らない");
    return false;
  }
  if (!/^https:\/\/hooks\.slack\.com\/services\/\S+$/.test(url))
    throw new Error("SLACK_WEBHOOK_URL が Slack の Webhook の形ではありません");
  for (const [i, { text, blocks }] of messages.entries()) {
    if (i > 0) await wait();
    let status;
    try {
      const response = await post(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          text,
          blocks,
          mrkdwn: false,
          parse: "none",
          link_names: false,
          unfurl_links: false,
          unfurl_media: false,
        }),
        redirect: "error",
      });
      status = response.status;
      if (status !== 200) status = `${status}${await reasonOf(response)}`;
    } catch {
      // 元の誤りの文には URL が入ることがあるので、そのまま出さない
      status = "通信の失敗";
    }
    if (status !== 200)
      throw new Error(`Slack に送れませんでした（${status}）`);
  }
  log(`Slack に ${messages.length}通を送った`);
  return true;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = process.argv[2];
  if (!file) {
    console.error(
      "使い方：node scripts/slack-notice.mjs <Markdown のファイル>",
    );
    process.exit(2);
  }
  try {
    const sent = await send(messagesOf(readFileSync(file, "utf8")), {
      url: process.env.SLACK_WEBHOOK_URL,
    });
    // 送った時だけ、届いたことを残す手順を動かす
    if (sent && process.env.GITHUB_OUTPUT)
      appendFileSync(process.env.GITHUB_OUTPUT, "sent=true\n");
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exit(1);
  }
}
