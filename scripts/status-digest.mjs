// 状況の要約を作る。AIの定期の確認（毎日7時と17時）で、計画、PR、点検、監視をまとめて読まずに済むようにする
// 使い方：GH_TOKEN=… GH_REPO=owner/name node scripts/status-digest.mjs > digest.md
// 出すもの：計画の着手漏れ、開いているPR、今日点検する役割、監視の Issue、受け入れ基準のテストの数
// 根拠：作業記録 2026-12-15（オーナーの指示「チェックなどもGHAに移譲できる部分はそちらをうまく利用してください。」）
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const planPath = "docs/plan/release-plan.md";
export const rolesPath = "docs/team-roles.md";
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
    const from = key(Number(m1), Number(d1));
    const to = m2 ? key(Number(m2), Number(d2)) : from;
    const text = `${m1}/${d1}${m2 ? `から${m2}/${d2}` : ""}：${work.trim().slice(0, 80)}`;
    if (from <= now && now <= to) todayRows.push(text);
    else if (to < now && !donePattern.test(work)) overdue.push(text);
  }
  return { today: todayRows, overdue };
}

/** 役割の表から、今日点検する役割を選ぶ */
export function rolesDueToday(markdown, today) {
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
      schedule === "毎日" ||
      schedule === `毎週${weekdays[today.weekday]}曜` ||
      (schedule === "毎月1日" && today.day === 1);
    if (isDue) due.push(`${role}：${what.slice(0, 60)}`);
  }
  return due;
}

/**
 * 定期の確認でAIが動くかを決める異常の一覧。どれも無ければ、AIは要約を読むだけで終える
 * オーナーの指示（2026-12-22 23:05）「GHAやLintなど決定論に寄せれる箇所はそちらに。」
 */
export function anomaliesOf({
  overdue = [],
  monitorOpen = [],
  failedRuns = [],
  newDiscussions = [],
  errors = [],
}) {
  return [
    ...overdue.map((r) => `計画の着手漏れ：${r}`),
    ...monitorOpen.map((n) => `監視の Issue が開いている：#${n}`),
    ...failedRuns.map((r) => `main の確かめが落ちている：${r}`),
    ...newDiscussions.map((d) => `新しい不具合の報告や要望：${d}`),
    ...errors.map((e) => `要約の確かめが落ちた：${e}`),
  ];
}

/** 異常の節。1行目だけで、AIが動くかが分かるようにする */
export function anomalySection(anomalies) {
  return anomalies.length === 0
    ? ["**異常：なし**", ""]
    : [
        `**異常：あり（${anomalies.length}件）**`,
        "",
        ...anomalies.map((a) => `- ${a}`),
        "",
      ];
}

const watchedWorkflows = [
  "ci.yml",
  "e2e.yml",
  "deploy.yml",
  "leaks.yml",
  "monitor.yml",
];

function gh(path) {
  return JSON.parse(execFileSync("gh", ["api", path], { encoding: "utf8" }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const repo = process.env.GH_REPO;
  const today = japanDate();
  const out = [
    `# 状況の要約（${today.month}/${today.day} ${weekdays[today.weekday]}曜）`,
    "",
  ];
  out.push(
    "AIの定期の確認で読むための要約です。作り方は docs/team-roles.md の「自動の確認」。異常が無い時、AIは動かない。",
    "",
  );
  const anomalyAt = out.length;
  const errors = [];

  const plan = planRows(readFileSync(planPath, "utf8"), today);
  out.push(
    "## 今日の計画",
    "",
    ...(plan.today.length ? plan.today.map((r) => `- ${r}`) : ["- なし"]),
    "",
  );
  out.push(
    "## 計画の着手漏れ",
    "",
    ...(plan.overdue.length ? plan.overdue.map((r) => `- ${r}`) : ["- なし"]),
    "",
  );

  const pulls = gh(`repos/${repo}/pulls?state=open&per_page=100`);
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

  const roles = rolesDueToday(readFileSync(rolesPath, "utf8"), today);
  out.push(
    "## 今日点検する役割",
    "",
    ...(roles.length ? roles.map((r) => `- ${r}`) : ["- なし"]),
    "",
  );

  const monitor = gh(`repos/${repo}/issues?state=open&per_page=100`).filter(
    (i) => !i.pull_request && i.title.startsWith("監視:"),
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
  for (const workflow of watchedWorkflows) {
    try {
      const run = gh(
        `repos/${repo}/actions/workflows/${workflow}/runs?branch=main&status=completed&per_page=1`,
      ).workflow_runs?.[0];
      if (run && run.conclusion === "failure")
        failedRuns.push(`${workflow}（${run.html_url}）`);
    } catch (error) {
      errors.push(
        `${workflow} の実行を読めない（${String(error.message).split("\n")[0]}）`,
      );
    }
  }

  const since = Date.now() - 24 * 3600 * 1000;
  const newDiscussions = [];
  try {
    const [owner, name] = repo.split("/");
    const data = JSON.parse(
      execFileSync(
        "gh",
        [
          "api",
          "graphql",
          "-f",
          `query=query { repository(owner: "${owner}", name: "${name}") { discussions(first: 20, orderBy: {field: CREATED_AT, direction: DESC}) { nodes { number title createdAt category { name } } } } }`,
        ],
        { encoding: "utf8" },
      ),
    );
    for (const d of data.data.repository.discussions.nodes) {
      if (Date.parse(d.createdAt) >= since)
        newDiscussions.push(`Discussions #${d.number}（${d.category.name}）`);
    }
  } catch (error) {
    errors.push(
      `Discussions を読めない（${String(error.message).split("\n")[0]}）`,
    );
  }

  let summary;
  try {
    summary = execFileSync(
      "node",
      ["scripts/check-compliance-tests.mjs", "--summary"],
      { encoding: "utf8" },
    );
  } catch (error) {
    summary = `${error.stdout ?? ""}- **確かめ**：落ちた。${String(error.stderr ?? "").split("\n")[0]}`;
  }
  out.push("## 受け入れ基準のテスト", "", summary.trim(), "");
  out.splice(
    anomalyAt,
    0,
    ...anomalySection(
      anomaliesOf({
        overdue: plan.overdue,
        monitorOpen: monitor.map((i) => i.number),
        failedRuns,
        newDiscussions,
        errors,
      }),
    ),
  );
  console.log(out.join("\n"));
}
