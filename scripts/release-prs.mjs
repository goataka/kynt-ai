// 版に入るPRの番号と数を出す。判断書（docs/release-decision/版.md）と実行の記録の数に使う
// 使い方：node scripts/release-prs.mjs <この版のリリース候補（rc/版 か、その先頭）> [前の版を公開した release のコミット（既定は origin/release）]
// 前の版を公開した release のマージの2つ目の親（前の版のリリース候補の先頭）から、この版のリリース候補までの、main の一本目の親の列にあるPRを数える
// 根拠：版 0.5.0 で、判断書のPRの数え方をレビューで直した（#390、版 0.5.0 の振り返りの RT-02）
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { execMaxBuffer } from "./exec-buffer.mjs";

/** コミットの件名の列から、末尾の (#番号) を古い順に取り出す */
export function prNumbers(subjects) {
  return subjects
    .split("\n")
    .map((line) => /\(#(\d+)\)$/.exec(line.trim())?.[1])
    .filter((n) => n !== undefined)
    .map(Number)
    .reverse();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [rc, released = "origin/release"] = process.argv.slice(2);
  if (!rc) {
    console.error(
      "使い方：node scripts/release-prs.mjs <この版のリリース候補> [前の版を公開した release のコミット]",
    );
    process.exit(1);
  }
  const git = (...args) =>
    execFileSync("git", args, { encoding: "utf8", maxBuffer: execMaxBuffer });
  const previous = git("rev-parse", `${released}^2`).trim();
  const numbers = prNumbers(
    git("log", "--first-parent", "--format=%s", `${previous}..${rc}`),
  );
  console.log(
    `${numbers.length} 件：${numbers.map((n) => `#${n}`).join("、")}`,
  );
}
