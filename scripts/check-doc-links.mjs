// 文書の中のリンクが切れていないかを確かめる
// 使い方：node scripts/check-doc-links.mjs
// 見るもの：リポジトリの Markdown の、相対パスのリンクと、見出しへのリンク（#…）。外のURLは見ない
// 見出しの名前は GitHub と同じ作り方にする（小文字にし、記号を除き、空白をハイフンにする）
// 根拠：作業記録 2026-12-15（オーナーの指示「チェックなどもGHAに移譲できる部分はそちらをうまく利用してください。」）
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const skipDirs = new Set([
  "node_modules",
  "dist",
  ".git",
  "playwright-report",
  "test-results",
  "coverage",
]);

/** GitHub の見出しのアンカーと同じ文字列を作る */
export function slugify(heading) {
  return heading
    .trim()
    .toLowerCase()
    .replace(/[`*_~]/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[^\p{L}\p{N}\p{M} -]/gu, "")
    .replace(/ /g, "-");
}

/** Markdown の見出しから、アンカーの一覧を作る。同じ名前は -1、-2 と番号を付ける */
export function anchorsOf(markdown) {
  const counts = new Map();
  const anchors = new Set();
  let inCode = false;
  for (const line of markdown.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) inCode = !inCode;
    if (inCode) continue;
    const match = /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    if (!match) continue;
    const base = slugify(match[1]);
    const n = counts.get(base) ?? 0;
    counts.set(base, n + 1);
    anchors.add(n === 0 ? base : `${base}-${n}`);
  }
  for (const m of markdown.matchAll(/<a\s+(?:id|name)="([^"]+)"/g))
    anchors.add(m[1]);
  return anchors;
}

/** Markdown の中のリンク先を取り出す。コードの中は除く */
export function linksOf(markdown) {
  const links = [];
  let inCode = false;
  markdown.split("\n").forEach((line, index) => {
    if (/^\s*(```|~~~)/.test(line)) inCode = !inCode;
    if (inCode) return;
    const text = line.replace(/`[^`]*`/g, "");
    for (const m of text.matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
      links.push({ target: m[1], line: index + 1 });
    }
  });
  return links;
}

function markdownFiles(dir) {
  const files = [];
  for (const name of readdirSync(dir)) {
    if (skipDirs.has(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) files.push(...markdownFiles(path));
    else if (name.endsWith(".md")) files.push(path);
  }
  return files;
}

const copiedDir = "docs/records/decisions";
const copiedList = "docs/records/decisions-origin.sha256";

/**
 * kynt-ai から一字も変えずに写した意思決定の記録（kynt-ai-team だけにある一覧に載り、SHA-256 が同じもの）
 * 中身を直せないので、フォルダの外へのリンクは、行き先が無くてもよい。元のファイルで読む
 */
function copiedRecords(root) {
  const list = join(root, copiedList);
  if (!existsSync(list)) return new Set();
  return new Set(
    [
      ...readFileSync(list, "utf8").matchAll(
        // 名前は記録のものだけ。ほかの場所のファイルを、写しとして外せないように
        /^([0-9a-f]{64}) {2}(\d{4}-[^/\s]+\.md)$/gm,
      ),
    ]
      .map(([, hash, name]) => ({ hash, file: join(root, copiedDir, name) }))
      .filter(
        ({ hash, file }) =>
          existsSync(file) &&
          createHash("sha256").update(readFileSync(file)).digest("hex") ===
            hash,
      )
      .map(({ file }) => file),
  );
}

/** 切れているリンクの一覧を返す */
export function brokenLinks(root = ".") {
  const anchorCache = new Map();
  const anchorsFor = (file) => {
    if (!anchorCache.has(file))
      anchorCache.set(file, anchorsOf(readFileSync(file, "utf8")));
    return anchorCache.get(file);
  };
  const problems = [];
  const copied = copiedRecords(root);
  for (const file of markdownFiles(root)) {
    for (const { target, line } of linksOf(readFileSync(file, "utf8"))) {
      if (/^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
      const [rawPath, rawAnchor] = target.split("#");
      const path = decodeURIComponent(rawPath);
      const resolved =
        path === "" ? file : normalize(join(dirname(file), path));
      if (!existsSync(resolved)) {
        if (copied.has(file) && dirname(resolved) !== dirname(file)) continue;
        problems.push(`${file}:${line} ${target}：ファイルが無い`);
        continue;
      }
      if (
        rawAnchor === undefined ||
        rawAnchor === "" ||
        !resolved.endsWith(".md")
      )
        continue;
      if (/^L\d+(-L\d+)?$/.test(rawAnchor)) continue;
      const anchor = decodeURIComponent(rawAnchor);
      if (!anchorsFor(resolved).has(anchor)) {
        problems.push(`${file}:${line} ${target}：見出しが無い`);
      }
    }
  }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const problems = brokenLinks(".");
  if (problems.length > 0) {
    console.error(`切れているリンクが ${problems.length} 件あります`);
    for (const p of problems) console.error(`- ${p}`);
    process.exit(1);
  }
  console.log("文書のリンクは切れていません");
}
