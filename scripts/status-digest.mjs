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
    "AIの定期の確認で読むための要約です。作り方は docs/team-roles.md の「自動の確認」。",
    "",
  );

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
  console.log(out.join("\n"));
}
