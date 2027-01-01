// 画面の自動確認のこの台で要る、Playwright のブラウザ（firefox、webkit）を出す。無ければ何も出さない
// 使い方：pnpm exec playwright test --list --reporter=json --test-list=この台の分.txt | node scripts/e2e-browsers.mjs
// 台ごとに流す試験は決まっていて、Chrome だけの台もある。要らない台で Firefox と Safari を入れると、
// 入れる手順の遅れ（不具合の記録 D-079）で、使わないブラウザのために台が落ちるため
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Chrome は GitHub Actions の Ubuntu に入っているものを使うので、入れない */
const chromeProjects = new Set(["パソコン", "スマートフォン"]);

/** 一覧（JSON）にある試験のプロジェクトの名前 */
export function projectsOf(report) {
  const names = new Set();
  const visit = (suite) => {
    for (const spec of suite.specs ?? [])
      for (const test of spec.tests) names.add(test.projectName);
    for (const child of suite.suites ?? []) visit(child);
  };
  for (const suite of report.suites ?? []) visit(suite);
  return names;
}

/**
 * プロジェクトの名前から、要るブラウザを決める（playwright.config.ts）
 * 知らない名前は、どちらも要ると見る。足りないまま動かして落とすより、入れすぎる方がよい
 */
export function browsersFor(names) {
  const needed = new Set();
  for (const name of names) {
    if (chromeProjects.has(name)) continue;
    if (name.startsWith("Firefox")) needed.add("firefox");
    else if (name.startsWith("Safari") || name === "iPhone")
      needed.add("webkit");
    else ["firefox", "webkit"].forEach((browser) => needed.add(browser));
  }
  return [...needed].sort();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const names = projectsOf(JSON.parse(readFileSync(0, "utf8")));
  if (names.size === 0) {
    console.error("この台で流す試験が、一覧に1件もありません");
    process.exit(1);
  }
  console.log(browsersFor(names).join(" "));
}
