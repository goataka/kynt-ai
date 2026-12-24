// PRを出す前に、本文の「変更の種類」と「手順の記録」が、PRの記録のワークフローの読める形かを確かめる
// 使い方：PRを出す前は pnpm run pr:body 本文のファイル [先のブランチ（既定は main）]
//         レビューを頼む前は pnpm run pr:body PRの番号（GitHub の本文と変えたファイルを読む）
// S10（作成とは別のセッションのレビュー）はPRを出した後に付くので、ここでは見ない。確かめの中身は check-pr-record.mjs と同じ
// 出どころ：不具合の記録 D-011。本文を雛形から作らず、手順の記録の形が崩れたまま出した
import { execFileSync } from "node:child_process";
import { execMaxBuffer } from "./exec-buffer.mjs";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { problems } from "./check-pr-record.mjs";

/** レビューの前に分かる欠け。空なら、レビューの記録が付けば通る */
export function bodyProblems({
  body,
  prFiles,
  baseRef = "main",
  firstCommitAt,
}) {
  return problems({
    body,
    reviews: [],
    prFiles,
    filesSince: () => [],
    baseRef,
    firstCommitAt,
  }).filter((found) => !found.startsWith("S10："));
}

function ghJson(path) {
  return JSON.parse(
    execFileSync("gh", ["api", path], {
      encoding: "utf8",
      maxBuffer: execMaxBuffer,
    }),
  );
}

function fromPullRequest(number) {
  const repo = process.env.GITHUB_REPOSITORY ?? "goataka/kynt-ai";
  const pr = ghJson(`repos/${repo}/pulls/${number}`);
  const prFiles = ghJson(
    `repos/${repo}/pulls/${number}/files?per_page=100`,
  ).map((f) => f.filename);
  const [first] = ghJson(`repos/${repo}/pulls/${number}/commits?per_page=100`);
  return {
    body: pr.body ?? "",
    prFiles,
    baseRef: pr.base.ref,
    firstCommitAt: first?.commit.committer.date,
  };
}

function fromFile(file, baseRef) {
  const prFiles = execFileSync(
    "git",
    ["diff", "--name-only", `origin/${baseRef}...HEAD`],
    { encoding: "utf8", maxBuffer: execMaxBuffer },
  )
    .split("\n")
    .filter(Boolean);
  const [firstCommitAt] = execFileSync(
    "git",
    [
      "log",
      "--reverse",
      "--no-merges",
      "--format=%cI",
      `origin/${baseRef}..HEAD`,
    ],
    { encoding: "utf8", maxBuffer: execMaxBuffer },
  )
    .split("\n")
    .filter(Boolean);
  return { body: readFileSync(file, "utf8"), prFiles, baseRef, firstCommitAt };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [target, baseRef = "main"] = process.argv.slice(2);
  if (!target) {
    console.error(
      "使い方：pnpm run pr:body 本文のファイル [先のブランチ]、または pnpm run pr:body PRの番号",
    );
    process.exit(2);
  }
  const found = bodyProblems(
    /^#?\d+$/.test(target)
      ? fromPullRequest(target.replace("#", ""))
      : fromFile(target, baseRef),
  );
  if (found.length > 0) {
    console.error(
      `PRの本文に欠けがあります（docs/process.md）：\n${found.map((f) => `- ${f}`).join("\n")}`,
    );
    process.exit(1);
  }
  console.log("PRの本文は、レビューの記録のほかはそろっています。");
}
