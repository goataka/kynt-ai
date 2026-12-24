// 横に動かす表の枠を、TableScroll の部品だけで作っているかを確かめる
// 枠を div で直に作ると、キーボードで動かせず、axe の scrollable-region-focusable に当たる。D-031、AC-K13
// 表（<table>）を TableScroll の枠に入れ忘れていないかも確かめる。枠の外の表は、左の帯で狭い本文で列が1字ずつ縦に折れる（D-020、D-061）。
// 枠に入れない表は、すぐ前の行に「TableScroll の外：わけ」を書く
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

const outsideMark = /TableScroll の外：/;

/** TableScroll の枠に入っておらず、わけも書いていない表を、行の番号と中身で返す */
export function tablesOutsideFrame(source) {
  const lines = source.split("\n");
  const found = [];
  let depth = 0;
  lines.forEach((text, index) => {
    if (/<TableScroll(?:[\s>]|$)/.test(text)) depth += 1;
    if (/<table[\s>]/.test(text) && depth === 0) {
      const before = lines[index - 1] ?? "";
      if (!outsideMark.test(before)) {
        found.push({ line: index + 1, text: text.trim() });
      }
    }
    if (/<\/TableScroll>/.test(text)) depth = Math.max(0, depth - 1);
  });
  return found;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  let failed = false;
  for (const name of readdirSync(root)) {
    if (!name.endsWith(".tsx") || name === allowed) continue;
    const file = join(root, name);
    const source = readFileSync(file, "utf8");
    for (const { line, text } of rawFramesOf(source)) {
      console.error(
        `${file}:${line} 表の枠は TableScroll の部品で作る：${text}`,
      );
      failed = true;
    }
    for (const { line, text } of tablesOutsideFrame(source)) {
      console.error(
        `${file}:${line} 表を TableScroll の枠に入れるか、すぐ前の行に「TableScroll の外：わけ」を書く：${text}`,
      );
      failed = true;
    }
  }
  if (failed) process.exit(1);
  console.log(
    "横に動かす表の枠は、すべて TableScroll の部品で作られ、表は枠に入っています",
  );
}
