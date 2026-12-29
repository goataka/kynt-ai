// PR の先頭のコミットで、確かめごとの最新の実行が通っているかを確かめる
// 使い方：GH_REPO=owner/name node scripts/check-head-checks.mjs <PRの番号>
// リリースPRでオーナーに Approve を頼む前に使う。Approve の後と同じく「PRの記録」の最新の実行が success であることを求める
// 根拠：版 0.9.0 で、「PRの記録」が下書きを外した時から落ちたまま Approve を頼んだ（不具合の記録 D-075）
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { execMaxBuffer } from "./exec-buffer.mjs";

/** 必ず通っている必要がある確かめ。飛ばされた（skipped）では足りない */
export const requiredChecks = ["PRの記録", "check", "e2e", "gitleaks"];

/**
 * 名前の合う実行のうち、中身を確かめた最新のもの。飛ばされた実行は何も確かめていないので、ほかの実行がある時は選ばない
 * 下書きの間に飛ばされた実行と、下書きを外して動いた実行は、始まりの順が入れ替わることがある（不具合の記録 D-081）
 */
export function latestRun(checkRuns, name) {
  const named = checkRuns.filter((run) => run.name === name);
  const evaluated = named.filter((run) => run.conclusion !== "skipped");
  return (evaluated.length > 0 ? evaluated : named).sort((a, b) =>
    String(b.started_at ?? "").localeCompare(String(a.started_at ?? "")),
  )[0];
}

/**
 * 確かめごとに最新の実行を選び、通っていないものを返す
 * 通っているとみなすのは success だけ。必ず要る確かめは、無いか skipped でも通っていないとする
 */
export function failingChecks(checkRuns, required = requiredChecks) {
  const latest = new Map();
  for (const run of checkRuns) {
    const prev = latest.get(run.name);
    if (!prev || (run.started_at ?? "") > (prev.started_at ?? ""))
      latest.set(run.name, run);
  }
  const problems = [];
  for (const name of required) {
    const run = latestRun(checkRuns, name);
    if (!run) problems.push(`${name}：実行がありません`);
    else if (run.status !== "completed")
      problems.push(`${name}：まだ終わっていません（${run.status}）`);
    else if (run.conclusion !== "success")
      problems.push(`${name}：最新の実行が ${run.conclusion} です`);
  }
  for (const [name, run] of latest) {
    if (required.includes(name)) continue;
    if (["failure", "cancelled", "timed_out"].includes(run.conclusion))
      problems.push(`${name}：最新の実行が ${run.conclusion} です`);
  }
  return problems;
}

function main() {
  const number = process.argv[2];
  const repo = process.env.GH_REPO;
  const gh = (path) =>
    JSON.parse(
      execFileSync("gh", ["api", path], {
        encoding: "utf8",
        maxBuffer: execMaxBuffer,
      }),
    );
  const pr = gh(`repos/${repo}/pulls/${number}`);
  const runs = gh(
    `repos/${repo}/commits/${pr.head.sha}/check-runs?per_page=100`,
  ).check_runs;
  const problems = failingChecks(runs);
  if (pr.draft)
    problems.push("下書きのままです。下書きを外すと「PRの記録」が動きます");
  if (problems.length > 0) {
    console.error(
      `#${number}（${pr.head.sha.slice(0, 7)}）の確かめが通っていません：\n${problems.map((p) => `- ${p}`).join("\n")}`,
    );
    process.exit(1);
  }
  console.log(
    `#${number}（${pr.head.sha.slice(0, 7)}）の確かめは、どれも最新の実行が通っています`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
