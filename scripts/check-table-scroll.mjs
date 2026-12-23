// 横に動かす表の枠を、TableScroll の部品だけで作っているかを確かめる
// 枠を div で直に作ると、キーボードで動かせず、axe の scrollable-region-focusable に当たる。D-031、AC-K13
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = "src/ui";
const allowed = "TableScroll.tsx";
const rawFrame = /className="table-scroll"/;

/** 部品のほかで枠を直に作った行を、行の番号と中身で返す */
export function rawFramesOf(source) {
  return source
    .split("\n")
    .map((text, index) => ({ line: index + 1, text: text.trim() }))
    .filter(({ text }) => rawFrame.test(text));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  let failed = false;
  for (const name of readdirSync(root)) {
    if (!name.endsWith(".tsx") || name === allowed) continue;
    const file = join(root, name);
    for (const { line, text } of rawFramesOf(readFileSync(file, "utf8"))) {
      console.error(
        `${file}:${line} 表の枠は TableScroll の部品で作る：${text}`,
      );
      failed = true;
    }
  }
  if (failed) process.exit(1);
  console.log("横に動かす表の枠は、すべて TableScroll の部品で作られています");
}
