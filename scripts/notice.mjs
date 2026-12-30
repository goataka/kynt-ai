// オーナーへの知らせの文を、記録とPRから決まった処理で作る（.github/workflows/notice.yml）
// 使い方：node scripts/notice.mjs start | daily | verdict <公開の基準の結果のファイル> | published
//   出す先は標準出力。送らない時は何も出さずに成功で終わる。Slack へは scripts/slack-notice.mjs が送る
// 送るのは、着手、公開の判定、公開の完了と公開の後の確かめ、日次レポートと、部品の判定（文は scripts/parts-report.mjs が作る）。承認や設定の依頼、質問、問題の報告は送らない（マネージャーがメインのチャットで伝える）
// 出どころ：オーナーの指示（2026-12-29 19:56）「私への通知はGHAを利用して、Slackでも良いです。」と、それを受けたマネージャーの依頼
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { execMaxBuffer } from "./exec-buffer.mjs";
import { editionSummary } from "./release-candidate.mjs";
import { editionOf, japanTime, passedCount } from "./release-published.mjs";
import { jobLog } from "./job-log.mjs";

/** 機能の候補の表から、番号の行と、その説明の行を読む */
export function candidateOf(priorities, number) {
  const lines = priorities.split("\n");
  const row = lines.findLast((l) => l.startsWith(`| ${number} |`));
  if (!row) return undefined;
  const header = lines
    .slice(0, lines.indexOf(row))
    .findLast((l) => /^\| 要件 \|/.test(l));
  const cells = (l) =>
    l
      .split("|")
      .slice(1, -1)
      .map((c) => c.trim());
  const at = (name) => cells(row)[cells(header ?? "").indexOf(name)];
  return {
    title: at("内容"),
    points: at("合計"),
    from: at("出した会社や視点"),
    note: lines
      .findLast((l) => l.startsWith(`- **${number}**：`))
      ?.slice(`- **${number}**：`.length),
  };
}

/** 検証役の AI（Muse）が演じている会社と視点。候補の表では短く書いているので、知らせでは、実在の会社と読み違えないように言い足す */
const museRoles = [
  "ひかり",
  "あおば精密",
  "まちかど",
  "セーフガード",
  "ネクストリンク",
  "あぐりファーム",
  "みなとホテルズ",
  "ひだまり保育",
  "みらい物流建設",
  "グローバル商事",
  "さくらケア",
  "外部監査・統制",
];

/** 候補の表の「出した会社や視点」を、だれの声かが分かる文にする */
export function voiceOf(from) {
  const isMuse = (name) => museRoles.some((role) => name.includes(role));
  // 括弧の中の読点では分けない
  const names = from.split(/、(?![^（]*）)/).map((name) => name.trim());
  const muse = names.filter(isMuse);
  const others = names.filter((name) => !isMuse(name));
  return [
    ...(muse.length > 0
      ? [
          `検証役の AI（Muse）が演じる${muse.map((name) => `「${name}」`).join("")}`,
        ]
      : []),
    ...others,
  ].join("、");
}

/** 着手の知らせ。候補の番号があれば表から、無ければ（不具合の直しなど）渡された題名、だれの困りごと、理由から作る */
export function startNotice({ number, title, who, reason }, priorities) {
  if (number) {
    const found = candidateOf(priorities, number);
    if (!found?.title)
      throw new Error(`機能の候補の表に ${number} がありません`);
    return [
      `## 着手：${number}（${found.points}点）`,
      "",
      `- **作るもの**：${found.title}`,
      ...(found.from ? [`- **だれの声か**：${voiceOf(found.from)}`] : []),
      ...(found.note ? [`- **理由**：${found.note}`] : []),
    ].join("\n");
  }
  const missing = Object.entries({
    題名: title,
    だれの困りごと: who,
    理由: reason,
  })
    .filter(([, value]) => !value?.trim())
    .map(([name]) => name);
  if (missing.length > 0)
    throw new Error(`着手の知らせに足りないもの：${missing.join("、")}`);
  const line = (value) => value.replaceAll(/\s*\n\s*/g, " ").trim();
  return [
    `## 着手：${line(title)}`,
    "",
    `- **だれの、どの困りごと**：${line(who)}`,
    `- **理由**：${line(reason)}`,
  ].join("\n");
}

const dailyReportUrl =
  "https://github.com/goataka/kynt-ai/blob/reports/daily-report.md";

/** 日次レポートの1つの役割の表を、件数、完了、目安の合計、作業の名前にまとめる。1つの作業は、直しの行が続くので名前でまとめる */
function roleSummary(section) {
  const [heading, ...lines] = section.split("\n");
  const rows = lines
    .filter((l) => /^\| \d{2}:\d{2}から/.test(l))
    .map((l) =>
      l
        .split("|")
        .slice(1, -1)
        .map((c) => c.trim()),
    );
  if (rows.length === 0) return section.trimEnd();
  const works = new Map();
  let calls = 0;
  for (const [, work, estimate, status] of rows) {
    // 同じ作業の後の行が、今の状態
    works.set(work, /^完了/.test(status));
    calls += Number(/約\s*(\d+)\s*回/.exec(estimate)?.[1] ?? 0);
  }
  const done = [...works.values()].filter(Boolean).length;
  return [
    heading,
    `作業 ${works.size}件（完了 ${done}件、未完了 ${works.size - done}件）、ツール呼び出しの目安 約${calls}回`,
    ...[...works].map(([work, ok]) => `- ${ok ? "完了" : "未完了"}：${work}`),
    "",
  ].join("\n");
}

/** 日次レポート。朝の1回だけ、前の日に活動があった時に送る。長い日は役割ごとにまとめ、くわしい表はリンクで見る。前置きは外す */
export function dailyNotice(report, japanHour, limit = 3000) {
  if (japanHour >= 12 || /^活動なし$/m.test(report)) return "";
  const [title, ...sections] = report.split(/^(?=## )/m);
  if (sections.length === 0) return report;
  const full = [title.split("\n")[0], "", ...sections].join("\n");
  if (full.length <= limit) return full;
  return [
    title.split("\n")[0],
    "",
    ...sections.map(roleSummary),
    "",
    `[くわしいレポート](${dailyReportUrl})`,
  ].join("\n");
}

/** 公開の判定の結果。レビューの役の判定の記録がまだ無い間（途中の実行）は送らない */
export function verdictNotice(report) {
  if (!/^公開の判定：/m.test(report)) return "";
  if (/「公開の判定」の記録が無い/.test(report)) return "";
  const version = /（版 ([\d.]+)、リリースPR #(\d+)/.exec(report);
  if (!version) throw new Error("公開の基準の結果に、版とPRの番号がありません");
  const rows = [
    ...report.matchAll(/^\| (\d+) \| ([^|]+) \| ([^|]+) \| [^|]*\|$/gm),
  ].map(([, no, name, result]) => `- ${no} ${name}：${result}`);
  const ok = /^公開の判定：公開してよい$/m.test(report);
  const reasons = report
    .slice(report.search(/^公開の判定：/m))
    .split("\n")
    .slice(1)
    .filter((l) => l.startsWith("- "));
  return [
    `## 版 ${version[1]} の公開の判定：${ok ? "公開してよい" : "まだ公開しない"}`,
    "",
    ...rows,
    ...(ok || reasons.length === 0 ? [] : ["", "**足りないこと**", ...reasons]),
    "",
    `リリースPR #${version[2]}`,
  ].join("\n");
}

/** 公開の完了と、公開の後の確かめの結果 */
export function publishedNotice({ version, deployedAt, passed, summary, url }) {
  return [
    `## 版 ${version}（実証版 第${editionOf(version)}版）を公開しました`,
    "",
    `- **公開した時刻**：${japanTime(deployedAt)}`,
    `- **公開の後の確かめ**：公開した画面の自動の確かめ ${passed}件が、すべて通った`,
    `- **変わったこと**：${summary}`,
    `- **くわしく**：[リリース判断書](${url}/blob/main/docs/release-decision/${version}.md)、[使ってみる](https://goataka.github.io/kynt-ai/)`,
  ].join("\n");
}

/** 同じ知らせをもう送ったか。statuses は新しい順。同じ種類の最後の印が、同じ中身なら送っている */
export const alreadySent = (statuses, { context, description }) =>
  statuses.find((s) => s.context === context)?.description === description;

const repo = process.env.GITHUB_REPOSITORY;
const run = (command, args) =>
  execFileSync(command, args, {
    encoding: "utf8",
    maxBuffer: execMaxBuffer,
    stdio: "pipe",
  });
const gh = (path) => JSON.parse(run("gh", ["api", path]));

/** まだ送っていなければ、文を返し、送った後にコミットへ付ける印をファイルに書く */
function once(text, mark) {
  if (!text) return "";
  const statuses = gh(
    `repos/${repo}/commits/${mark.sha}/statuses?per_page=100`,
  );
  if (alreadySent(statuses, mark)) return "";
  if (process.env.MARK_FILE)
    writeFileSync(process.env.MARK_FILE, JSON.stringify(mark));
  return text;
}

function verdict(report) {
  const text = verdictNotice(report);
  if (!text) return "";
  const short = /、先頭 ([0-9a-f]{7,40})/.exec(report)?.[1];
  return once(text, {
    sha: gh(`repos/${repo}/commits/${short}`).sha,
    context: "公開の判定の知らせ",
    description: text.split("\n")[0].slice("## ".length),
  });
}

function published() {
  const runId = process.env.SOURCE_RUN_ID;
  const sha = gh(`repos/${repo}/commits/release`).sha;
  // 公開した版そのものを見た実行だけを使う。確認用の場所の更新の後にも同じ確かめが動くため
  const jobs = gh(
    `repos/${repo}/actions/runs/${runId}/jobs?per_page=100`,
  ).jobs.filter((j) => /^e2e-part/.test(j.name));
  if (jobs.length === 0 || jobs.some((j) => j.conclusion !== "success"))
    return "";
  const logs = jobs.map((j) => jobLog(run, repo, j.id));
  if (!logs.every((log) => log.includes(`公開中の版：${sha}`))) return "";
  const deploy = gh(
    `repos/${repo}/actions/runs?head_sha=${sha}&event=push&status=success&per_page=100`,
  ).workflow_runs.find((r) => r.path === ".github/workflows/deploy.yml");
  if (!deploy) return "";
  const file = (path) =>
    Buffer.from(
      gh(`repos/${repo}/contents/${path}?ref=${sha}`).content,
      "base64",
    ).toString();
  const { version } = JSON.parse(file("package.json"));
  const text = publishedNotice({
    version,
    deployedAt: deploy.updated_at,
    passed: passedCount(logs),
    summary: editionSummary(file("public/about/releases/index.html"), version),
    url: `https://github.com/${repo}`,
  });
  return once(text, {
    sha,
    context: "公開の知らせ",
    description: `版 ${version} の公開を知らせた`,
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , kind, file] = process.argv;
  const env = process.env;
  if (kind === "start")
    console.log(
      startNotice(
        {
          number: env.NUMBER?.trim(),
          title: env.TITLE,
          who: env.WHO,
          reason: env.REASON,
        },
        readFileSync("docs/requirements/feature-priority.md", "utf8"),
      ),
    );
  else if (kind === "daily")
    console.log(
      dailyNotice(
        readFileSync(file, "utf8"),
        (new Date().getUTCHours() + 9) % 24,
      ),
    );
  else if (kind === "verdict") console.log(verdict(readFileSync(file, "utf8")));
  else if (kind === "published") console.log(published());
  else {
    console.error(
      "使い方：node scripts/notice.mjs start | daily ファイル | verdict ファイル | published",
    );
    process.exit(2);
  }
}
