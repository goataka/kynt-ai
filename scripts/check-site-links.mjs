// サイトの紹介（紹介ページ、リリース情報、使う画面）から、リポジトリの文書へリンクしていないかを確かめる
// 機能や製品の紹介はサイトで完結させる。オーナーの指示（2026-12-22 22:46）「機能や製品に関する紹介はリポジトリへリンクせず、サイトで完結するようにしてください。」
// 不具合と要望の窓口（Discussions）は紹介ではないため残してよい。
// 使い方のページ（docs から作るページ）は、作る時にリポジトリへのリンクを外す（src/build/manual.ts、そのテスト）
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const roots = ["public", "src/ui"];
const repositoryLink =
  /https:\/\/github\.com\/goataka\/kynt-ai(?![\w.-])(?!\/discussions)[^"'`\s)<]*/g;

/** リポジトリへのリンクを、行の番号と中身で返す */
export function repositoryLinksOf(source) {
  return source.split("\n").flatMap((text, index) =>
    [...text.matchAll(repositoryLink)].map((match) => ({
      line: index + 1,
      link: match[0],
    })),
  );
}

function filesOf(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return filesOf(path);
    return /\.(html|tsx?|js)$/.test(name) && !/\.test\./.test(name)
      ? [path]
      : [];
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  let failed = false;
  for (const file of roots.flatMap(filesOf)) {
    for (const { line, link } of repositoryLinksOf(
      readFileSync(file, "utf8"),
    )) {
      console.error(
        `${file}:${line} 紹介はサイトで完結させ、リポジトリへリンクしない：${link}`,
      );
      failed = true;
    }
  }
  if (failed) process.exit(1);
  console.log("サイトの紹介は、リポジトリの文書へリンクしていません");
}
