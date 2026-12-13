// リリースノートの「入っている機能」と、利用者向けのリリース情報のページが食い違っていないかを確かめる
// 使い方：node scripts/check-release-info.mjs
// リリースノートの機能（- **名前**：）ごとに、ページに data-feature="名前" の項目が要る。逆も同じ
// 根拠：Agent.md の「利用者向けの文書」
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const releaseNotesPath = "docs/release-notes.md";
export const releasesPagePath = "public/about/releases/index.html";

/** リリースノートの最初の「### 入っている機能」の節から、機能の名前を取り出す */
export function featuresInReleaseNotes(markdown) {
  const lines = markdown.split("\n");
  const start = lines.findIndex((line) => line.trim() === "### 入っている機能");
  if (start === -1) return [];
  const names = [];
  for (const line of lines.slice(start + 1)) {
    if (/^#{1,3} /.test(line)) break;
    const match = /^- \*\*(.+?)\*\*：/.exec(line);
    if (match) names.push(match[1]);
  }
  return names;
}

/** ページの data-feature の値を取り出す */
export function featuresInPage(html) {
  return [...html.matchAll(/data-feature="([^"]+)"/g)].map((m) => m[1]);
}

/** 食い違いを返す。両方に同じ名前があれば空 */
export function compareFeatures(notes, page) {
  const pageSet = new Set(page);
  const notesSet = new Set(notes);
  return {
    missingInPage: notes.filter((name) => !pageSet.has(name)),
    missingInNotes: page.filter((name) => !notesSet.has(name)),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const notes = featuresInReleaseNotes(readFileSync(releaseNotesPath, "utf8"));
  const page = featuresInPage(readFileSync(releasesPagePath, "utf8"));
  const { missingInPage, missingInNotes } = compareFeatures(notes, page);
  for (const name of missingInPage) {
    console.error(
      `${releasesPagePath}: リリースノートの「${name}」がありません。利用者の言葉で1から2行を足してください`,
    );
  }
  for (const name of missingInNotes) {
    console.error(
      `${releaseNotesPath}: リリース情報のページの「${name}」が、入っている機能にありません`,
    );
  }
  if (notes.length === 0 || missingInPage.length + missingInNotes.length > 0) {
    if (notes.length === 0) {
      console.error(`${releaseNotesPath}: 入っている機能が読めません`);
    }
    process.exit(1);
  }
  console.log(
    `リリース情報はリリースノートと合っています（${notes.length} 機能）`,
  );
}
