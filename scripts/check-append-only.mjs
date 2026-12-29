// 追記だけの記録が、元のブランチの行を消したり、書き換えたり、並べ替えたりしていないかを確かめる
// 使い方：node scripts/check-append-only.mjs <元のブランチのコミット>（例：origin/main）
// 新しい行は、どこに足してもよい（main を取り込むと、自分の行が main の新しい行の前に並ぶため）
// 決まりは Agent.md の「記録」の「追記のみ」と、docs/records/README.md
import { execFileSync } from "node:child_process";
import { execMaxBuffer } from "./exec-buffer.mjs";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  branchOfChangeFile,
  collectedLines,
  isRecordOnlyChangeFile,
  kindOfChangeFile,
  markBranch,
} from "./changes.mjs";

/** 追記だけにする記録。フォルダは、その中の .md をすべて見る */
export const appendOnlyFiles = [
  "docs/records/work-log.md",
  "docs/records/usage-log.md",
];
export const appendOnlyFolders = ["docs/records/daily-reports/"];

/**
 * 元の行が、今の行の中に同じ順で残っているかを見る。
 * 残っていない最初の元の行を返す。全部残っていれば undefined
 */
export function firstMissingLine(before, after) {
  const oldLines = before.split(/\r?\n/);
  const newLines = after.split(/\r?\n/);
  let j = 0;
  for (let i = 0; i < oldLines.length; i++) {
    while (j < newLines.length && newLines[j] !== oldLines[i]) j++;
    if (j === newLines.length) return { line: i + 1, text: oldLines[i] };
    j++;
  }
  return undefined;
}

/**
 * 集めて消した追記（file）の行のうち、集めた先（collected）に無い最初の行。全部あれば undefined
 * 使用量の記録は、集める時に PR の欄が空の行へブランチの印が入る（changes.mjs の markBranch）。その形だけは同じ行とみなす。D-080
 */
export function lostCollectedLine(file, before, collected) {
  const kind = kindOfChangeFile(file);
  const lines = new Set(collected.split(/\r?\n/));
  return collectedLines(kind, before).find(
    (line) =>
      !lines.has(line) &&
      !(
        kind === "usage-log" &&
        lines.has(markBranch(line, branchOfChangeFile(file)))
      ),
  );
}

const git = (args) =>
  execFileSync("git", args, { encoding: "utf8", maxBuffer: execMaxBuffer });

/** 元のコミットにある、確かめるファイルの一覧 */
export function targetsAt(base) {
  const listed = git([
    "ls-tree",
    "-r",
    "--name-only",
    base,
    "--",
    ...appendOnlyFolders,
  ])
    .split("\n")
    .filter((f) => f.endsWith(".md"));
  const files = appendOnlyFiles.filter((f) => {
    try {
      git(["cat-file", "-e", `${base}:${f}`]);
      return true;
    } catch {
      return false;
    }
  });
  return [...files, ...listed];
}

function main() {
  const base = process.argv[2];
  if (!base) {
    console.error("元のブランチのコミットを指定する（例：origin/main）");
    process.exit(2);
  }
  const problems = [];
  // PRごとの作業記録と使用量の記録の追記（docs/changes/）は、マージした後は変えない。
  // 消してよいのは、まとめる道具で元のファイルへ集めた時だけで、その時は行が元のファイルに残っている
  const changeLogs = git([
    "ls-tree",
    "-r",
    "--name-only",
    base,
    "--",
    "docs/changes/",
  ])
    .split("\n")
    .filter(isRecordOnlyChangeFile);
  for (const file of changeLogs) {
    const before = git(["show", `${base}:${file}`]);
    if (existsSync(file)) {
      const missing = firstMissingLine(before, readFileSync(file, "utf8"));
      if (missing)
        problems.push(
          `${file}：元の ${missing.line} 行目のあたりで、前の行が消えたか、書き換わったか、入れ替わっている：${missing.text.slice(0, 80)}`,
        );
      continue;
    }
    const target =
      kindOfChangeFile(file) === "work-log"
        ? "docs/records/work-log.md"
        : "docs/records/usage-log.md";
    // 見出しと表の見出しを除く、すべての行が元のファイルにあるか
    const lost = lostCollectedLine(file, before, readFileSync(target, "utf8"));
    if (lost)
      problems.push(
        `${file}：消した追記の行が ${target} にありません。まとめる道具（node scripts/changes.mjs assemble）で集めます：${lost.slice(0, 80)}`,
      );
  }
  for (const file of targetsAt(base)) {
    if (!existsSync(file)) {
      problems.push(`${file}：ファイルが消えている`);
      continue;
    }
    const missing = firstMissingLine(
      git(["show", `${base}:${file}`]),
      readFileSync(file, "utf8"),
    );
    if (missing) {
      problems.push(
        `${file}：元の ${missing.line} 行目のあたりで、前の行が消えたか、書き換わったか、入れ替わっている：${missing.text.slice(0, 80)}`,
      );
    }
  }
  if (problems.length > 0) {
    for (const p of problems) console.error(p);
    console.error(
      "追記だけの記録は、前の行を変えない。訂正は新しい行で書く（Agent.md の「記録」）",
    );
    process.exit(1);
  }
  console.log("追記だけの記録は、前の行を変えていません");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
