// 画面の色が、見た目の決まり（docs/design/visual-guidelines.md）の変数だけで書かれているかを確かめる
// 色の値（#ffffff、rgb() など）は、変数を決める行（--名前: 値）にだけ書いてよい。D-013
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";

export const styleFiles = [
  "public/brand.css",
  "src/ui/styles.css",
  "public/about/about.css",
  "public/manual/manual.css",
];

const colorValue = /#[0-9a-fA-F]{3,8}\b|\b(?:rgb|rgba|hsl|hsla)\(/;
const tokenDefinition = /^\s*--[a-z0-9-]+\s*:/;

/** 変数を決める行のほかに色の値を書いた行を、行の番号と中身で返す。注釈の中は見ない */
export function directColors(css) {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, (comment) =>
    comment.replace(/[^\n]/g, " "),
  );
  return withoutComments
    .split("\n")
    .map((line, index) => ({ line: index + 1, text: line.trim() }))
    .filter(({ text }) => colorValue.test(text) && !tokenDefinition.test(text));
}

/**
 * 使っているのに、同じファイルで決めていない変数を返す。決めていない変数の宣言は効かず、黙って消える
 * 使い方のページの断りの枠の線が出なかった（レビュー 6462262258）ことの再発防止
 * 代わりの値を添えた var(--名前, 値) は、画面の部品から値を渡すものなので見ない
 */
export function undefinedTokens(css, importedDefinitions = []) {
  const defined = new Set([
    ...[...css.matchAll(/^\s*(--[a-z0-9-]+)\s*:/gm)].map((m) => m[1]),
    ...importedDefinitions,
  ]);
  const used = new Set(
    [...css.matchAll(/var\((--[a-z0-9-]+)\s*\)/g)].map((m) => m[1]),
  );
  return [...used].filter((name) => !defined.has(name)).sort();
}

/**
 * そのファイルが @import で読むファイルの、決めている変数。差し色の値を public/brand.css の1か所で決め、
 * 紹介サイトとアプリが読む形にしたため（経営者の指示 2026-12-25「アクセントカラーを#ffbe4dに。」）
 * 読むファイルの中身は、そのファイル自身も styleFiles に入れて同じ確かめを通す
 */
export function importedPathsOf(css, file) {
  return [
    ...css.matchAll(/^@import\s+(?:url\()?["']([^"']+)["']\)?\s*;/gm),
  ].map((m) => join(dirname(file), m[1]));
}

const definitionsOf = (css) =>
  [...css.matchAll(/^\s*(--[a-z0-9-]+)\s*:/gm)].map((m) => m[1]);

if (import.meta.url === `file://${process.argv[1]}`) {
  let failed = false;
  for (const file of styleFiles) {
    const css = readFileSync(file, "utf8");
    const imported = importedPathsOf(css, file).flatMap((path) =>
      definitionsOf(readFileSync(path, "utf8")),
    );
    for (const name of undefinedTokens(css, imported)) {
      console.error(
        `${file}：${name} を使っているが、このファイルで決めていない`,
      );
      failed = true;
    }
    for (const { line, text } of directColors(readFileSync(file, "utf8"))) {
      console.error(`${file}:${line} 色は見た目の決まりの変数で書く：${text}`);
      failed = true;
    }
  }
  if (failed) {
    console.error(
      "色を足す時は、docs/design/visual-guidelines.md の表と :root の変数に足してから使う",
    );
    process.exit(1);
  }
  console.log("画面の色は、すべて見た目の決まりの変数で書かれています");
}
