// レビューを頼む前に、そのPRが頼める状態かを確かめる
// 使い方：GH_REPO=owner/name node scripts/check-review-ready.mjs <PRの番号>（pnpm run pr:ready 番号）
// 差し戻しのうち、頼む前に機械で分かるものを止める。レビューと、レビューの後の確かめ（PRの記録）は減らさない
// 根拠：2026-12-20 から 12-26 の差し戻しを分けた結果（docs/references/rework-causes.md）
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { failingChecks } from "./check-head-checks.mjs";
import { execMaxBuffer } from "./exec-buffer.mjs";

/** レビューの前に通っている必要がある確かめ。「PRの記録」は下書きの間は動かないので入れない */
export const checksBeforeReview = ["check", "e2e", "gitleaks"];

/** 差分（unified diff）の、足した行か消した行の中身 */
export const linesOf = (patch, sign) =>
  (patch ?? "")
    .split("\n")
    .filter((line) => line.startsWith(sign))
    .map((line) => line.slice(1));

/**
 * 画面から無くなった文。短くした時に大事な条件が落ちていないかを、頼む前に自分で読む
 * 並べ替えや字下げだけの行は出さない
 */
export function removedScreenTexts(files) {
  const ui = files.filter(({ filename }) =>
    /^src\/ui\/(?!.*\.test\.).*\.tsx$/.test(filename),
  );
  const added = ui
    .flatMap(({ patch }) => linesOf(patch, "+"))
    .join("")
    .replaceAll(/\s/g, "");
  return ui
    .flatMap(({ patch }) => linesOf(patch, "-"))
    .map((line) => line.trim())
    .filter((line) => !/^(\/\/|\/?\*|\{\/\*)/.test(line))
    .flatMap((line) => line.match(/[^<>{}"`。]*[ぁ-ん][^<>{}"`。]*。/g) ?? [])
    .filter((text) => !added.includes(text.replaceAll(/\s/g, "")));
}

/** E2E が出した知らせのうち、紹介ページの写真が今の画面と違うもの。書体や撮り方を変えたPRで、見落として戻ることが2回あった（#612、#621） */
export const photoNotices = (annotations) =>
  annotations
    .filter(({ title }) => title === "紹介ページの写真")
    .map(({ message }) => message.split("。")[0]);

/** 頼む前に直すこと */
export function readyProblems({ checkRuns, mergeable }) {
  return [
    ...failingChecks(checkRuns, checksBeforeReview),
    ...(mergeable === false
      ? ["main と重なっています。取り込んでから頼みます"]
      : []),
    // GitHub は push や main が進んだ直後に、重なりを計算中として null で返す
    ...(typeof mergeable !== "boolean"
      ? [
          "main との重なりを GitHub がまだ計算中です。少し待ってもう一度動かします",
        ]
      : []),
  ];
}

function main() {
  const number = Number(process.argv[2]);
  const repo = process.env.GH_REPO ?? "goataka/kynt-ai";
  const run = (command, args) =>
    execFileSync(command, args, { encoding: "utf8", maxBuffer: execMaxBuffer });
  const gh = (path) => JSON.parse(run("gh", ["api", path]));
  const pages = (path) => {
    const all = [];
    for (let page = 1; ; page += 1) {
      const items = gh(`${path}?per_page=100&page=${page}`);
      all.push(...items);
      if (items.length < 100) return all;
    }
  };
  const readPull = () => gh(`repos/${repo}/pulls/${number}`);
  let pr = readPull();
  // 計算は数秒で終わるので、3秒おきに5回まで取り直す
  for (let i = 0; i < 5 && pr.mergeable === null; i += 1) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 3000);
    pr = readPull();
  }
  const files = pages(`repos/${repo}/pulls/${number}/files`);
  const checkRuns = gh(
    `repos/${repo}/commits/${pr.head.sha}/check-runs?per_page=100`,
  ).check_runs;
  const problems = readyProblems({ checkRuns, mergeable: pr.mergeable });
  const photos = photoNotices(
    checkRuns
      .filter((r) => r.name.startsWith("e2e-part"))
      .flatMap((r) => pages(`repos/${repo}/check-runs/${r.id}/annotations`)),
  );
  if (photos.length > 0)
    console.log(
      `紹介ページの写真の知らせが ${photos.length}件あります。画面を変えたためなら、版を出す前に撮り直します。書体や撮り方を変えたPRなら、頼む前に直します：\n${photos.map((t) => `- ${t}`).join("\n")}`,
    );
  const removed = removedScreenTexts(files);
  if (removed.length > 0)
    console.log(
      `画面から無くなった文です。大事な条件が落ちていないか読んでください：\n${removed.map((t) => `- ${t}`).join("\n")}`,
    );
  if (problems.length > 0) {
    console.error(
      `#${number}（${pr.head.sha.slice(0, 7)}）は、まだレビューを頼めません：\n${problems.map((p) => `- ${p}`).join("\n")}`,
    );
    process.exit(1);
  }
  console.log(
    `#${number}（${pr.head.sha.slice(0, 7)}）は、レビューを頼めます（check、e2e、gitleaks が通り、main との重なりも無い）`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
