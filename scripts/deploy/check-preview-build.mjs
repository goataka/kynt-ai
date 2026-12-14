// 作った確認用の版（/preview/）が、確認用として作られているかを確かめる。NF-13
// 確認用の版を作る仕組みが無い古い版や、作り方を取り違えた版を /preview/ に出すと、
// 公開版の置き場所（/kynt-ai/assets/）や公開版の保存のキー（kynt-ai:）を使ってしまう。そのような版は出さない
// 使い方：node scripts/deploy/check-preview-build.mjs [dir]（既定は dist/preview）
// Deploy は、確かめる版を取り出す前に、動かしたブランチのこのファイルを写して使う。確かめられる版のコードに頼らない
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const bannerMarker = 'class="kynt-preview-banner"';
const previewBase = "/kynt-ai/preview/";
const releaseKeyPrefix = "kynt-ai:";

/** @param {string} dir */
function filesIn(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? filesIn(path) : [path];
  });
}

/**
 * 見つけたことを返す。無ければ空
 * @param {string} dir
 * @returns {string[]}
 */
export function checkPreviewBuild(dir) {
  if (!existsSync(join(dir, "app", "index.html"))) {
    return [`${dir}/app/index.html が無い`];
  }
  const problems = [];
  const files = filesIn(dir);
  const name = (path) => relative(dir, path).split("\\").join("/");
  files
    .filter((path) => path.endsWith(".html"))
    .forEach((path) => {
      if (!readFileSync(path, "utf8").includes(bannerMarker)) {
        problems.push(`${name(path)}: 確認用の帯が無い`);
      }
    });
  const app = readFileSync(join(dir, "app", "index.html"), "utf8");
  const sources = [...app.matchAll(/\s(?:src|href)="(\/[^"]*)"/g)].map(
    (match) => match[1] ?? "",
  );
  if (sources.length === 0) {
    problems.push("app/index.html: 読み込むファイルが無い");
  }
  sources
    .filter((source) => !source.startsWith(previewBase))
    .forEach((source) =>
      problems.push(`app/index.html: ${source} が確認用の置き場所の外`),
    );
  if (!files.some((path) => name(path) === "preview-banner.css")) {
    problems.push("preview-banner.css が無い");
  }
  files
    .filter((path) => path.endsWith(".js"))
    .forEach((path) => {
      if (readFileSync(path, "utf8").includes(releaseKeyPrefix)) {
        problems.push(`${name(path)}: 公開版の保存のキーの接頭辞がある`);
      }
    });
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2] ?? "dist/preview";
  const problems = checkPreviewBuild(dir);
  problems.forEach((problem) => console.log(`::error::${problem}`));
  if (problems.length === 0)
    console.log(`${dir} は確認用の版として作られている`);
  process.exitCode = problems.length === 0 ? 0 : 1;
}
