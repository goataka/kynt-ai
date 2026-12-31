// 状況の要約を作る。AIの定期の確認（毎日7時と17時）で、計画、PR、点検、監視をまとめて読まずに済むようにする
// 使い方：GH_TOKEN=… GH_REPO=owner/name node scripts/status-digest.mjs > digest.md
// 出すもの：計画の着手漏れ、開いているPR、今日点検する役割、監視の Issue、スプリントの目標と振り返り、受け入れ基準のテストの数。火曜は、直近7日のやり直しの多い所も
// 根拠：作業記録 2026-12-15（オーナーの指示「チェックなどもGHAに移譲できる部分はそちらをうまく利用してください。」）
import { execFileSync } from "node:child_process";
import { sentAtOf } from "kynt-ai-team/scripts/check-pr-record.mjs";
import { execMaxBuffer } from "./exec-buffer.mjs";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { previousJapanDay, rowsByRole, usageText } from "./daily-report.mjs";
import { japanTime } from "./release-published.mjs";
import { reworkSection } from "./rework-ranking.mjs";
import {
  missingSprintRecords,
  sprintSection,
  workLogText,
} from "./sprints.mjs";

export const planPath = "docs/plan/release-plan.md";
export const rolesPath = "node_modules/kynt-ai-team/docs/team-roles.md";

const weekdays = ["日", "月", "火", "水", "木", "金", "土"];
const donePattern = /済ませた|済んだ|済み|前倒し/;

/** 日本時間の今の日付 */
export function japanDate(now = new Date()) {
  const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  return {
    year: jst.getUTCFullYear(),
    month: jst.getUTCMonth() + 1,
    day: jst.getUTCDate(),
    weekday: jst.getUTCDay(),
  };
}

/** コスト管理の役が、使う量をまとめる曜日（火曜）。kynt-ai-team の docs/team-roles.md */
const reworkWeekday = 2;

const isoOf = ({ year, month, day }) =>
  [year, String(month).padStart(2, "0"), String(day).padStart(2, "0")].join(
    "-",
  );

/** 計画の日ごとの行を、今日の行と、日付が過ぎて済んだと書いていない行に分ける */
export function planRows(markdown, today) {
  const todayRows = [];
  const overdue = [];
  const key = (month, day) => month * 100 + day;
  const now = key(today.month, today.day);
  for (const line of markdown.split("\n")) {
    const match =
      /^\| (\d{1,2})\/(\d{1,2})(?:から(\d{1,2})\/(\d{1,2}))? \| ([^|]*)\|/.exec(
        line,
      );
    if (!match) continue;
    const [, m1, d1, m2, d2, work] = match;
    // 使わないと決めた行（年末の凍結など）は、今日の行にも遅れにも出さない
    if (work.trim().startsWith("（使わない")) continue;
    const from = key(Number(m1), Number(d1));
    const to = m2 ? key(Number(m2), Number(d2)) : from;
    const text = `${m1}/${d1}${m2 ? `から${m2}/${d2}` : ""}：${work.trim().slice(0, 80)}`;
    if (from <= now && now <= to) todayRows.push(text);
    else if (to < now && !donePattern.test(work)) overdue.push(text);
  }
  return { today: todayRows, overdue };
}

/** 送れなかったと数える結果。時間切れと取り消しでも、知らせは届いていないことがある */
const undelivered = ["failure", "timed_out", "cancelled", "startup_failure"];

const isStart = (run) => run.display_title.startsWith("着手：");

/**
 * 送れなかった Slack への知らせ。どの知らせかが分かるよう、実行の名前を出し、その後に届いた同じ種類の知らせを添える
 * 直した後も隠さない。着手は、番号を題名に変えて送り直すことがあるので、次に届いた着手の名前を出す
 * sentAt(実行) は、Slack に届いた時刻。成功で終わっても、送る知らせが無かった実行は undefined
 */
export function failedNotices(runs, sentAt) {
  const isSameKind = (a, b) =>
    isStart(a) ? isStart(b) : a.display_title === b.display_title;
  const oldestFirst = [...runs].sort((a, b) =>
    a.created_at.localeCompare(b.created_at),
  );
  return runs
    .filter((run) => undelivered.includes(run.conclusion))
    .map((run) => {
      const next = oldestFirst.find(
        (later) =>
          later.created_at > run.created_at &&
          later.conclusion === "success" &&
          isSameKind(run, later) &&
          sentAt(later),
      );
      const after = next
        ? `この後の ${japanTime(sentAt(next))} に「${next.display_title}」が届いた`
        : "この後、同じ種類の知らせは届いていない";
      return `Slack への「${run.display_title}」（${run.html_url}）。${after}`;
    });
}

/** 役割の表から、今日点検する役割を選ぶ */
export function rolesDueToday(markdown, today, { includeDaily = true } = {}) {
  const section = markdown.split("## 役割と点検")[1]?.split("\n## ")[0] ?? "";
  const due = [];
  for (const line of section.split("\n")) {
    const cells = line.split("|").map((c) => c.trim());
    if (cells.length < 6 || cells[1] === "役割" || cells[1].startsWith("---"))
      continue;
    const role = cells[1];
    const what = cells[2];
    const schedule = cells[cells.length - 2];
    const isDue =
      (includeDaily && schedule === "毎日") ||
      schedule === `毎週${weekdays[today.weekday]}曜` ||
      (schedule === "毎月1日" && today.day === 1);
    if (isDue) due.push(`${role}：${what.slice(0, 60)}`);
  }
  return due;
}

/**
 * 定期の確認でAIが動く理由の一覧。どれも無ければ、AIは要約の1行目を読むだけで終える
 * 異常（着手漏れ、監視、main と release の確かめの失敗、要約の失敗）と、
 * Discussions は、当面見ない。オーナーの指示（2026-12-29 19:52）「Discussions は当面気にしなくて良いです。」
 * 決めた時機のやること（今日の計画、今日点検する役割）を数える
 * オーナーの指示（2026-12-22 23:05）「GHAやLintなど決定論に寄せれる箇所はそちらに。」
 */
export function reasonsOf({
  overdue = [],
  monitorOpen = [],
  failedRuns = [],
  errors = [],
  todayPlan = [],
  rolesDue = [],
  missingSprints = [],
  dailyReportDay,
}) {
  return [
    ...overdue.map((r) => `計画の着手漏れ：${r}`),
    ...monitorOpen.map((n) => `監視の Issue が開いている：#${n}`),
    ...failedRuns.map((r) => `確かめが落ちている：${r}`),
    ...errors.map((e) => `要約の確かめが落ちた：${e}`),
    ...todayPlan.map((r) => `今日の計画：${r}`),
    ...rolesDue.map((r) => `今日の点検：${r}`),
    ...(missingSprints.length > 0
      ? [
          `スプリントの書き漏れ：${missingSprints.join("、")}。後から作らず、漏れたことを次の振り返りに書く`,
        ]
      : []),
    ...(dailyReportDay
      ? [
          `日次レポート：${dailyReportDay} の分がある。マネージャーが reports ブランチの daily-report.md をそのままオーナーに届ける`,
        ]
      : []),
  ];
}

/** 要約の先頭の行。1行目だけで、AIが動くかが分かるようにする */
export function reasonLines(reasons, label) {
  return reasons.length === 0
    ? [`**動く理由：なし**（${label}）`, ""]
    : [
        `**動く理由：あり（${reasons.length}件）**（${label}）`,
        "",
        ...reasons.map((r) => `- ${r}`),
        "",
      ];
}

/** 見張る実行。公開の Deploy は release でも動くので、release も見る */
const watchedRuns = [
  ["ci.yml", "main"],
  ["e2e.yml", "main"],
  ["deploy.yml", "main"],
  ["deploy.yml", "release"],
  ["leaks.yml", "main"],
  ["monitor.yml", "main"],
  ["parts-report.yml", "main"],
  ["repeat-press.yml", "main"],
  ["status-digest.yml", "main"],
];

function gh(path) {
  return JSON.parse(
    execFileSync("gh", ["api", path], {
      encoding: "utf8",
      maxBuffer: execMaxBuffer,
    }),
  );
}

/** 失敗を errors に積み、代わりの値を返す。要約が途中で止まって、古い本文が残らないようにする */
function attempt(errors, what, fallback, run) {
  try {
    return run();
  } catch (error) {
    errors.push(`${what}（${String(error.message).split("\n")[0]}）`);
    return fallback;
  }
}

/** 1日分の、Slack への知らせの実行。飛ばした実行が多いので、要る結果ごとに読む */
function noticeRuns(repo) {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const created = encodeURIComponent(`>=${since.slice(0, 19)}Z`);
  const pageOf = (status, page) =>
    gh(
      `repos/${repo}/actions/workflows/notice.yml/runs?branch=main&status=${status}&created=${created}&per_page=100&page=${page}`,
    ).workflow_runs;
  const allOf = (status, page = 1) => {
    const runs = pageOf(status, page);
    return runs.length < 100 ? runs : [...runs, ...allOf(status, page + 1)];
  };
  return [...undelivered, "success"].flatMap((status) => allOf(status));
}

/** 実行ごとに、Slack に届いた時刻を1回だけ読む */
function sentTimeReader(repo) {
  const times = new Map();
  return (run) => {
    if (!times.has(run.id)) {
      const { jobs } = gh(`repos/${repo}/actions/runs/${run.id}/jobs`);
      times.set(run.id, sentAtOf(jobs));
    }
    return times.get(run.id);
  };
}

function main() {
  const repo = process.env.GH_REPO;
  const today = japanDate();
  const label = `${today.month}/${today.day} ${weekdays[today.weekday]}曜の要約`;
  const errors = [];
  const out = [
    `# 状況の要約（${today.month}/${today.day} ${weekdays[today.weekday]}曜）`,
    "",
    "AIの定期の確認で読むための要約です。作り方は kynt-ai-team の docs/team-roles.md の「自動の確認」。1行目が「動く理由：なし」の時、AIは動かない。",
    "",
  ];

  const plan = attempt(
    errors,
    "計画を読めない",
    { today: [], overdue: [] },
    () => planRows(readFileSync(planPath, "utf8"), today),
  );
  out.push(
    "## 今日の計画",
    "",
    ...(plan.today.length ? plan.today.map((r) => `- ${r}`) : ["- なし"]),
    "",
    "## 計画の着手漏れ",
    "",
    ...(plan.overdue.length ? plan.overdue.map((r) => `- ${r}`) : ["- なし"]),
    "",
  );

  const pulls = attempt(errors, "開いているPRを読めない", [], () =>
    gh(`repos/${repo}/pulls?state=open&per_page=100`),
  );
  out.push("## 開いているPR", "");
  if (pulls.length === 0) out.push("- なし");
  for (const pr of pulls) {
    const days = Math.floor(
      (Date.now() - Date.parse(pr.created_at)) / 86400000,
    );
    out.push(
      `- #${pr.number} ${pr.title}（${pr.draft ? "下書き、" : ""}${days}日前、${pr.user.login}）`,
    );
  }
  out.push("");

  const roles = attempt(errors, "役割の表を読めない", [], () =>
    rolesDueToday(readFileSync(rolesPath, "utf8"), today),
  );
  out.push(
    "## 今日点検する役割",
    "",
    ...(roles.length ? roles.map((r) => `- ${r}`) : ["- なし"]),
    "",
  );

  const monitor = attempt(errors, "監視の Issue を読めない", [], () =>
    gh(`repos/${repo}/issues?state=open&per_page=100`).filter(
      (i) => !i.pull_request && i.title.startsWith("監視:"),
    ),
  );
  out.push(
    "## 監視",
    "",
    monitor.length
      ? `- 開いている：#${monitor[0].number}`
      : "- 開いている監視の Issue は無い",
    "",
  );

  const failedRuns = [];
  for (const [workflow, branch] of watchedRuns) {
    const run = attempt(
      errors,
      `${workflow}（${branch}）の実行を読めない`,
      undefined,
      () =>
        gh(
          `repos/${repo}/actions/workflows/${workflow}/runs?branch=${branch}&status=completed&per_page=1`,
        ).workflow_runs?.[0],
    );
    if (run && run.conclusion === "failure")
      failedRuns.push(`${workflow}（${branch}、${run.html_url}）`);
  }

  // 知らせは、後の1通が届くと前の失敗が隠れるので、最後の1回だけでなく、前の要約からの1日分を見る
  failedRuns.push(
    ...attempt(errors, "Slack への知らせの実行を読めない", [], () =>
      failedNotices(noticeRuns(repo), sentTimeReader(repo)),
    ),
  );

  let summary;
  try {
    summary = execFileSync(
      "node",
      ["scripts/check-compliance-tests.mjs", "--summary"],
      { encoding: "utf8", maxBuffer: execMaxBuffer },
    );
  } catch (error) {
    errors.push("受け入れ基準のテストの確かめが落ちた");
    summary = `${error.stdout ?? ""}- **確かめ**：落ちた。${String(error.stderr ?? "").split("\n")[0]}`;
  }
  out.push("## 受け入れ基準のテスト", "", summary.trim(), "");

  // コスト管理の点検の日（毎週火曜）だけ、やり直しの多い所を足す。読めなくても、ほかの要約は出す
  if (today.weekday === reworkWeekday)
    out.push(
      ...attempt(
        errors,
        "やり直しの多い所を集められない",
        ["## やり直しの多い所", "", "- 集められなかった", ""],
        () => reworkSection(gh, repo, isoOf(today)),
      ),
    );

  // 朝（日本時間の正午より前）の要約だけで、前の日に活動があれば日次レポートの報告を理由に足す。夕方に二度動かないため
  const morning = (new Date().getUTCHours() + 9) % 24 < 12;
  const yesterday = previousJapanDay();
  const hadActivity = attempt(errors, "使用量の記録を読めない", false, () =>
    morning ? rowsByRole(usageText(), yesterday).size > 0 : false,
  );
  const workLog = attempt(errors, "作業記録を読めない", "", () =>
    workLogText(),
  );
  out.push(...sprintSection(workLog, yesterday));
  const reasons = reasonsOf({
    overdue: plan.overdue,
    monitorOpen: monitor.map((i) => i.number),
    failedRuns,
    errors,
    // 済んだと書いた計画の行と、毎日の点検は数えない。毎日の点検は、この要約と自動の確認が代わりに見る
    todayPlan: plan.today.filter((r) => !donePattern.test(r)),
    rolesDue: attempt(errors, "役割の表を読めない", [], () =>
      rolesDueToday(readFileSync(rolesPath, "utf8"), today, {
        includeDaily: false,
      }),
    ),
    // 日次レポートと同じく、朝の要約だけで知らせる
    missingSprints: morning ? missingSprintRecords(workLog, yesterday) : [],
    dailyReportDay: hadActivity ? yesterday : undefined,
  });
  console.log([...reasonLines(reasons, label), ...out].join("\n"));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
