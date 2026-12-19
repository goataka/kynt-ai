// CI の E2E のログから、画面の画像（e2e/helpers.ts の logScreenshot が出す「VISUAL 名前 番号 文字」の行）を
// JPEG か PNG のファイルに戻す。成果物を取り出せない所でも、前と後の画像を比べられるようにする
// 使い方：gh api repos/goataka/kynt-ai/actions/jobs/<ジョブの番号>/logs | node scripts/extract-visual-images.mjs <出す先のフォルダ>
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** 画像のデータの先頭から、ファイルの拡張子を決める */
export function extensionOf(data) {
  return data.subarray(0, 4).toString("latin1") === "\x89PNG" ? "png" : "jpg";
}

/**
 * ログの文字から、画像の名前ごとのデータを集める。同じ名前が2回あれば、後の回を使う。
 * 名前は英数字と「-」「_」だけにし、出す先のフォルダの外（../ など）に書けないようにする
 */
export function collectImages(log) {
  const parts = new Map();
  for (const line of log.split("\n")) {
    const match = /VISUAL ([A-Za-z0-9_-]+) (\d+) ([A-Za-z0-9+/=]+)\s*$/.exec(
      line,
    );
    if (!match) continue;
    const [, name, index, data] = match;
    if (index === "0") parts.set(name, []);
    parts.get(name)?.push(data);
  }
  return new Map(
    [...parts].map(([name, chunks]) => [
      name,
      Buffer.from(chunks.join(""), "base64"),
    ]),
  );
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const directory = process.argv[2];
  if (!directory) {
    console.error("出す先のフォルダを指定してください");
    process.exit(1);
  }
  mkdirSync(directory, { recursive: true });
  const images = collectImages(readFileSync(0, "utf8"));
  for (const [name, data] of images) {
    const file = `${name}.${extensionOf(data)}`;
    writeFileSync(join(directory, file), data);
    console.log(file);
  }
  if (images.size === 0) {
    console.error("ログに画像の行がありません");
    process.exit(1);
  }
}
