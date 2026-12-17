// 画面の色が、見た目の決まり（docs/design/visual-guidelines.md）の変数だけで書かれているかを確かめる
// 色の値（#ffffff、rgb() など）は、変数を決める行（--名前: 値）にだけ書いてよい。D-013
import { readFileSync } from "node:fs";

export const styleFiles = [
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

if (import.meta.url === `file://${process.argv[1]}`) {
  let failed = false;
  for (const file of styleFiles) {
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
