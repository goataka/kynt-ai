// 紹介ページの写真（public/about/images/*.webp）を今の画面で撮り、違う写真だけを差し替える
// 使い方：pnpm build && pnpm photos（GitHub Actions の「決まった作業」が動かす。cwebp と、CI と同じ書体が要る）
// 撮る画面、幅、データ、日時は、下の3つの試験に固定してある。写真を増やす時は、そこに足し、初めの1枚は、E2E のログから取り出した画像を手で置く（scripts/extract-visual-images.mjs）。次からはここが差し替える
// 出どころ：オーナーの指示（2026-12-29 19:46）「スクリーンショットの取り直してやフォーマットチェック、リリースノートの作成など
// 決まった作業に関しては決定論的な処理にできる限り寄せるようにしてください。」
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  readFileSync,
  readdirSync,
  statSync,
} from "node:fs";
import { fileURLToPath } from "node:url";
import { execMaxBuffer } from "./exec-buffer.mjs";

const imageDirectory = "public/about/images";
const workDirectory = "test-results/intro-photos";
const specs = [
  "e2e/about-screenshots.spec.ts",
  "e2e/quick-guide.spec.ts",
  "e2e/mobile.spec.ts",
];
/** 3つの試験のうち、写真を撮るものの題名 */
const titles = "紹介ページ(の画面の画像|の、役割ごとに|に載せる)";

/** 比べた結果（名前、違う点の割合、違うか同じ）を読む */
export function parseResults(text) {
  return text
    .split("\n")
    .filter(Boolean)
    .map((line) => line.split("\t"))
    .map(([name, percent, state]) => ({
      name,
      percent,
      stale: state === "違う",
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** 載せてあるのに撮らなかった写真。題名や名前が変わって漏れた時に止める */
export function missedPhotos(published, results) {
  const taken = new Set(results.map(({ name }) => name));
  return published.filter((name) => !taken.has(name));
}

/** 実行の要約に出す表 */
export function summaryOf(results) {
  const stale = results.filter((r) => r.stale);
  return [
    `## 紹介ページの写真：${results.length}枚のうち、${stale.length}枚を差し替えた`,
    "",
    "| 写真 | 色の違う点 | 結果 |",
    "| --- | --- | --- |",
    ...results.map(
      ({ name, percent, stale: changed }) =>
        `| ${name}.webp | ${percent}% | ${changed ? "差し替えた。見て確かめる" : "同じ"} |`,
    ),
  ].join("\n");
}

function main() {
  execFileSync(
    "pnpm",
    [
      "exec",
      "playwright",
      "test",
      ...specs,
      "--project=パソコン",
      "--project=スマートフォン",
      "-g",
      titles,
    ],
    {
      stdio: ["ignore", "ignore", "inherit"],
      maxBuffer: execMaxBuffer,
      env: { ...process.env, CI: "1", UPDATE_INTRO_IMAGES: "1" },
    },
  );
  const results = parseResults(
    readFileSync(`${workDirectory}/result.tsv`, "utf8"),
  );
  const published = readdirSync(imageDirectory)
    .filter((file) => file.endsWith(".webp"))
    .map((file) => file.slice(0, -".webp".length));
  const missed = missedPhotos(published, results);
  if (missed.length > 0) {
    console.error(`撮らなかった写真があります：${missed.join("、")}`);
    process.exit(1);
  }
  for (const { name } of results.filter((r) => r.stale)) {
    const target = `${imageDirectory}/${name}.webp`;
    if (existsSync(target))
      copyFileSync(target, `${workDirectory}/${name}-before.webp`);
    // 品質を下げると文字の縁の色が変わり、今の画面と違う写真になる（#612）。劣化なしで、いちばん小さくなる設定にする
    execFileSync(
      "cwebp",
      [
        "-quiet",
        "-lossless",
        "-z",
        "9",
        `${workDirectory}/${name}.png`,
        "-o",
        target,
      ],
      { maxBuffer: execMaxBuffer },
    );
    if (statSync(target).size === 0) throw new Error(`${target} が空です`);
  }
  console.log(summaryOf(results));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
