// 役割ごとの日次レポートを、使用量の記録とPRのレビューの記録から決まった手順で作る
// 使い方：GH_TOKEN=… GH_REPO=owner/name node scripts/daily-report.mjs [2026-12-22]（日付を省くと日本時間の前の日）
// 出すもの：担当（役割）ごとの作業、トークンかその目安、完了・未完了、PR。レビューの記録の数と結果
// 活動が無い日は何も出さない（オーナーの指示 2026-12-15 23:24「日次のレポートは活動が無い日は不要です。」）
// 根拠：オーナーの指示（2026-12-22 23:05）「GHAやLintなど決定論に寄せれる箇所はそちらに。」
import { execFileSync } from "node:child_process";
import { execMaxBuffer } from "./exec-buffer.mjs";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import {
  branchMark,
  branchOfChangeFile,
  changeFiles,
  changesDir,
  kindOfChangeFile,
  markBranch,
  usageRows,
} from "./changes.mjs";
import { fileURLToPath } from "node:url";
import { reviewsOn } from "kynt-ai-team/scripts/count-reviews.mjs";

export const usagePath = "docs/records/usage-log.md";

/** 組織と統制のリポジトリ（公開）。ワークフローが team/ に取り出した時だけ、その記録も読む */
export const teamName = "kynt-ai-team";
export const teamDir = "team";

/** まだ集めていないPRごとの記録の行 */
const pendingRows = (files, read) =>
  files
    .filter((f) => kindOfChangeFile(f) === "usage-log")
    .map((f) =>
      usageRows(read(f))
        .map((row) => markBranch(row, branchOfChangeFile(f)))
        .join("\n"),
    );

/**
 * PR の欄と作業の文の番号、ブランチの印に、team のものだと分かる名前を付ける。この側の同じ番号や同じ名前のブランチと取り違えないため
 * 作業の文に「kynt-ai の #12」のようにリポジトリの名前が書いてある番号は、そのままにする（D-102）
 * team にまだ無い大きい番号は、名前を省いて書いた kynt-ai のもの（引き継ぎ書の記録の「#716 と #717 を足す」）なので、そのままにする
 */
const teamRow = (row, newestTeamPull) => {
  const cells = row.split("|");
  if (cells[4])
    cells[4] = cells[4].replaceAll(
      /(?<![\w/-]|kynt-ai(?:-team)?(?: の)? )#(\d+)\b/g,
      (whole, number) =>
        Number(number) <= newestTeamPull ? `${teamName}${whole}` : whole,
    );
  const cell = (cells[8] ?? "").trim();
  if (/^#?\d+$/.test(cell)) cells[8] = ` ${teamName}#${cell.replace("#", "")} `;
  else if (cell.startsWith(branchMark))
    cells[8] = ` ${branchMark}${teamName}/${cell.slice(branchMark.length).trim()} `;
  return cells.join("|");
};

/** 取り出した kynt-ai-team の使用量の記録の行。無い時は空 */
function teamUsage(team, read, newestTeamPull) {
  const readTeam = (path) => read(`${team}/${path}`);
  const dir = `${team}/${changesDir}`;
  const files = existsSync(dir)
    ? readdirSync(dir)
        .sort()
        .map((name) => `${changesDir}/${name}`)
    : [];
  return [
    ...(existsSync(`${team}/${usagePath}`) ? [readTeam(usagePath)] : []),
    ...pendingRows(files, readTeam),
  ]
    .flatMap(usageRows)
    .map((row) => teamRow(row, newestTeamPull));
}

/**
 * 使用量の記録の全文。まだ集めていないPRごとの記録（docs/changes/）も入れる
 * 前の日の活動を見る所は、どれもこれを使う。1つだけ前の読み方のままで、要約が日次レポートを知らせなかった（D-078）
 * newestTeamPull は team のPRのいちばん新しい番号。分からない時は、team の記録の番号をどれも team のものと見る
 */
export function usageText(
  files = changeFiles(),
  read = (path) => readFileSync(path, "utf8"),
  team = teamDir,
  newestTeamPull = Number.POSITIVE_INFINITY,
) {
  return [
    read(usagePath),
    ...pendingRows(files, read),
    ...teamUsage(team, read, newestTeamPull),
  ].join("\n");
}

/** 日本時間の前の日を 2026-12-22 の形で返す */
export function previousJapanDay(now = new Date()) {
  return new Date(now.getTime() + 9 * 3600 * 1000 - 86400000)
    .toISOString()
    .slice(0, 10);
}

/**
 * PR の一覧から、ブランチの印か PR の番号で PR を引く関数を作る
 * 書いた時には PR の番号もマージも分からないため、レポートを作る時に引く
 * teamPulls は kynt-ai-team の PR。番号とブランチの名前がこの側の PR と重なるので、名前の付いた形（teamRow）で引く
 */
export function prLookup(pulls, teamPulls = []) {
  const byBranch = new Map();
  const byNumber = new Map();
  // 一覧は更新の新しい順。同じブランチ名の PR が複数ある時は、新しい方を引く
  for (const pr of pulls) {
    const branch = pr.head.ref.replaceAll("/", "-");
    if (!byBranch.has(branch)) byBranch.set(branch, pr);
    byNumber.set(pr.number, pr);
  }
  for (const pr of teamPulls) {
    const branch = `${teamName}/${pr.head.ref.replaceAll("/", "-")}`;
    const named = { ...pr, repoName: teamName };
    if (!byBranch.has(branch)) byBranch.set(branch, named);
    byNumber.set(`${teamName}#${pr.number}`, named);
  }
  return (cell) => {
    if (cell.startsWith(branchMark))
      return byBranch.get(cell.slice(branchMark.length).trim());
    const number = /^#?(\d+)$/.exec(cell)?.[1];
    return byNumber.get(number === undefined ? cell : Number(number));
  };
}

const prName = (pr) => `${pr.repoName ?? ""}#${pr.number}`;

/** PR の状態から、完了・未完了を決める。引けない時は記録のままにする */
function statusOf(pr, note) {
  if (pr === undefined) return note;
  if (pr.merged_at) return `完了（${prName(pr)} をマージ）`;
  if (pr.state === "closed") return `未完了（${prName(pr)} を閉じた）`;
  return note === "-" ? "未完了（レビュー待ち）" : note;
}

/** 使用量の記録の表から、その日の行を担当ごとにまとめる */
export function rowsByRole(markdown, day, lookup = () => undefined) {
  const groups = new Map();
  for (const line of markdown.split("\n")) {
    if (!line.startsWith(`| ${day} |`)) continue;
    const cells = line.split("|").map((c) => c.trim());
    const [, , start, end, work, role, tokens, estimate, pr, note] = cells;
    const found = lookup(pr ?? "");
    const row = {
      time: `${start}から${end}`,
      work,
      tokens: tokens && tokens !== "-" ? tokens : (estimate ?? "-"),
      status: statusOf(found, note && note !== "-" ? note : "-"),
      pr: found ? prName(found) : pr || "-",
    };
    const key = role || "-";
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return groups;
}

const titleOf = (day) => `# ${day} の日次レポート（自動）`;

/** 日次レポートの本文を作る。活動が無い日は空の文字を返す */
export function dailyReport(
  markdown,
  day,
  reviewResults = [],
  lookup = () => undefined,
) {
  const groups = rowsByRole(markdown, day, lookup);
  if (groups.size === 0 && reviewResults.length === 0) return "";
  const out = [titleOf(day), ""];
  out.push(
    "使用量の記録と、PRのレビューの記録から作った。マネージャーはこのレポートをそのままオーナーに届ける。",
    "記録はPRのマージで main に入るため、マージ前の作業は次の日のレポートに出ることがある。完了・未完了と PR は、レポートを作る時の PR の状態から出す。",
    "",
  );
  for (const [role, rows] of groups) {
    out.push(`## ${role}`, "");
    out.push("| 時刻 | 作業 | トークン | 完了・未完了 | PR |");
    out.push("| --- | --- | --- | --- | --- |");
    for (const r of rows)
      out.push(
        `| ${r.time} | ${r.work} | ${r.tokens} | ${r.status} | ${r.pr} |`,
      );
    out.push("");
  }
  if (reviewResults.length > 0) {
    const counts = new Map();
    for (const r of reviewResults) counts.set(r, (counts.get(r) ?? 0) + 1);
    out.push(
      "## レビュー",
      "",
      `- レビューの記録：${reviewResults.length}件（${[...counts].map(([k, v]) => `${k} ${v}件`).join("、")}）`,
      "",
    );
  }
  return out.join("\n");
}

/** team の読めなかったものをレポートに書く。この側に活動が無い日も「活動なし」にせず、読めなかったことを出す */
export const withMissing = (report, day, missing) =>
  missing
    ? `${report || `${titleOf(day)}\n\nこの側の活動は無い\n`}\n- ${teamName} の${missing}は読めなかった\n`
    : report;

function main() {
  const day = process.argv[2] ?? previousJapanDay();
  const repo = process.env.GH_REPO;
  const gh = (path) =>
    JSON.parse(
      execFileSync("gh", ["api", path], {
        encoding: "utf8",
        maxBuffer: execMaxBuffer,
      }),
    );
  const pullsOf = (name, pages) =>
    pages.flatMap((page) =>
      gh(
        `repos/${name}/pulls?state=all&sort=updated&direction=desc&per_page=100&page=${page}`,
      ),
    );
  const reviewsOf = (name, pulls) =>
    pulls
      .slice(0, 50)
      .flatMap((pr) =>
        reviewsOn(
          day,
          gh(`repos/${name}/pulls/${pr.number}/reviews?per_page=100`),
        ),
      );
  const pulls = pullsOf(repo, [1, 2, 3]);
  const teamRepo = `${repo.split("/")[0]}/${teamName}`;
  // team を読めない時も、この側のレポートは出す。黙って減らず、読めなかったことを書く
  let teamPulls = [];
  let teamResults = [];
  let missing = existsSync(`${teamDir}/docs`) ? "" : "記録";
  if (!missing)
    try {
      teamPulls = pullsOf(teamRepo, [1]);
      teamResults = reviewsOf(teamRepo, teamPulls);
    } catch {
      missing = "PRの状態とレビューの数";
    }
  process.stdout.write(
    withMissing(
      dailyReport(
        usageText(
          undefined,
          undefined,
          undefined,
          teamPulls.length > 0
            ? Math.max(...teamPulls.map(({ number }) => number))
            : undefined,
        ),
        day,
        [...reviewsOf(repo, pulls), ...teamResults],
        prLookup(pulls, teamPulls),
      ),
      day,
      missing,
    ),
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
