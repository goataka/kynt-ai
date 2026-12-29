// オーナーへの知らせを Slack に送る（.github/workflows/notice.yml が main の上で動かす）
// 使い方：SLACK_WEBHOOK_URL=… node scripts/slack-notice.mjs <Markdown のファイル>
// 文は、記録とPRから決まった処理で作った Markdown を、Slack の書き方に直すだけ。AIは書かない
// 出どころ：オーナーの指示（2026-12-29 19:56）「私への通知はGHAを利用して、Slackでも良いです。」
import { appendFileSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const repositoryUrl = "https://github.com/goataka/kynt-ai";
const allowedLink =
  /^https:\/\/(github\.com\/goataka\/|goataka\.github\.io\/)[^\s<>|]*$/;

/** Slack の制御の文字を逃がす。<!channel> や <@人> の形の呼び出しも、偽のリンクも作れなくなる */
export const escapeSlack = (text) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/** 1行の中のリンク、PRの番号、太字。リンクはこのリポジトリとサイトのものだけを残し、ほかは文だけにする */
export function inline(text) {
  const links = [];
  const keep = (url, label) => {
    links.push(`<${url}|${escapeSlack(label).replaceAll("|", "／")}>`);
    return `\u0000${links.length - 1}\u0000`;
  };
  const replaced = text
    .replaceAll("\u0000", "")
    .replace(/\[([^\]]*)\]\(([^)\s]*)\)/g, (_, label, url) =>
      allowedLink.test(url) ? keep(url, label || url) : label,
    )
    .replace(
      /(^|[^\w/])#(\d+)\b/g,
      (_, before, number) =>
        `${before}${keep(`${repositoryUrl}/pull/${number}`, `#${number}`)}`,
    );
  return escapeSlack(replaced)
    .replace(/\*\*([^*]+)\*\*/g, "*$1*")
    .replace(/\u0000(\d+)\u0000/g, (_, i) => links[Number(i)]);
}

const cellsOf = (line) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((cell) => cell.trim());

/** Markdown を Slack の行に直す。見出しは太字、表は1行ずつの箇条書き（見出しの行は出さない） */
export function toSlackLines(markdown) {
  const lines = markdown.replaceAll("\r", "").split("\n");
  return lines.flatMap((line, i) => {
    const heading = /^#{1,6} (.+)$/.exec(line);
    if (heading) return [`*${inline(heading[1]).replaceAll("*", "")}*`];
    if (/^\s*\|/.test(line)) {
      if (/^\s*\|[\s|:-]+\|?\s*$/.test(line)) return [];
      if (/^\s*\|[\s|:-]+\|?\s*$/.test(lines[i + 1] ?? "")) return [];
      return [`• ${inline(cellsOf(line).filter(Boolean).join("｜"))}`];
    }
    return [inline(line.replace(/^(\s*)- /, "$1• "))];
  });
}

/** 1通が長すぎないように、行の切れ目で分ける */
export function messagesOf(markdown, limit = 3500) {
  const messages = [];
  let current = "";
  for (const line of toSlackLines(markdown)) {
    const short = line.length > limit ? `${line.slice(0, limit - 1)}…` : line;
    if (current.length + short.length + 1 > limit) {
      messages.push(current);
      current = "";
    }
    current += `${short}\n`;
  }
  messages.push(current);
  return messages
    .map((m) => m.replaceAll(/\n{3,}/g, "\n\n").trim())
    .filter(Boolean);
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
  for (const [i, text] of messages.entries()) {
    if (i > 0) await wait();
    let status;
    try {
      const response = await post(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          text,
          parse: "none",
          link_names: false,
          unfurl_links: false,
          unfurl_media: false,
        }),
        redirect: "error",
      });
      status = response.status;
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
