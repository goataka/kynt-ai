// 画面の自動確認（E2E）の試験を、前の実行の時間で台ごとに均等に分け、この台で流す分の一覧を出す（版 0.14.0 の振り返りの RT-52）
// 使い方：pnpm exec playwright test --list | node scripts/e2e-shards.mjs 1 3 > この台の分.txt
//         pnpm exec playwright test --test-list=この台の分.txt
// 時間の表の作り直し：node scripts/e2e-shards.mjs --times 実行のログ… > scripts/e2e-times.json
// わけ：Playwright の --shard は試験の数で前から分ける。長い試験が1つのファイルに集まっていて、1台だけ12分、ほかは4分から6分かかっていた
// 時間の表が古くても、試験は漏れない。表に無いものは1件5秒と見るので、偏るだけ
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** 1台で同時に動かす数（GitHub Actions の Ubuntu で Playwright が決める数） */
const workers = 2;
/** Firefox と Safari を入れる台で、余分にかかる秒 */
const installSeconds = 60;
const unknownSeconds = 5;
const chromeProjects = new Set(["パソコン", "スマートフォン"]);

/** `playwright test --list` の行。1件が1行で、そのまま --test-list に渡せる */
export function testsOf(list) {
  const tests = list.split("\n").flatMap((line) => {
    const [, project, file] = /^\s+\[([^\]]+)\] › ([^:]+):\d+/.exec(line) ?? [];
    return project ? [{ line: line.trim(), project, file }] : [];
  });
  const total = Number(/^Total: (\d+) tests? in/m.exec(list)?.[1]);
  // 題名に改行があるなど、読めない行があれば、漏らさずに止める
  if (tests.length !== total)
    throw new Error(
      `試験の一覧を読めません（全部で ${total}件、読めたのは ${tests.length}件）`,
    );
  if (new Set(tests.map(({ line }) => line)).size !== tests.length)
    throw new Error("同じ行の試験があります");
  return tests;
}

/** 1件の秒の見込み。「Firefox（影響するユースケース）」は、同じファイルのパソコンの1.5倍と見る */
export const secondsOf = ({ project, file }, times) =>
  times[`${project} ${file}`] ??
  (times[`パソコン ${file}`] ?? unknownSeconds) *
    (chromeProjects.has(project) ? 1 : 1.5);

/** 台の終わる時の見込み。1つのファイルの試験は、1つずつ順に動く */
const finishOf = ({ sum, files, needsInstall }) =>
  Math.max(sum / workers, ...files.values()) +
  (needsInstall ? installSeconds : 0);

/** 長いものから順に、いちばん早く終わる台に入れる。どの台でも同じ分け方になる */
export function splitTests(tests, count, times) {
  const parts = Array.from({ length: count }, () => ({
    tests: [],
    sum: 0,
    files: new Map(),
    needsInstall: false,
  }));
  const added = (part, test, seconds) => {
    const key = `${test.project} ${test.file}`;
    return {
      tests: [...part.tests, test],
      sum: part.sum + seconds,
      files: new Map(part.files).set(key, (part.files.get(key) ?? 0) + seconds),
      needsInstall: part.needsInstall || !chromeProjects.has(test.project),
    };
  };
  const ordered = tests
    .map((test, index) => ({ test, index, seconds: secondsOf(test, times) }))
    .sort((a, b) => b.seconds - a.seconds || a.index - b.index);
  for (const { test, seconds } of ordered) {
    const next = parts.map((part) => added(part, test, seconds));
    const finishes = next.map(finishOf);
    const best = finishes.indexOf(Math.min(...finishes));
    parts[best] = next[best];
  }
  return parts.map((part) => ({
    tests: part.tests,
    seconds: Math.round(finishOf(part)),
  }));
}

/** 実行のログから、プロジェクトとファイルごとの、1件の平均の秒 */
export function timesOf(log) {
  const sums = new Map();
  for (const line of log.split("\n")) {
    const [, project, file, value, unit] =
      /✓\s+\d+ \[([^\]]+)\] › (?:e2e\/)?([^:]+):\d+.*\(([\d.]+)(ms|s|m)\)\s*$/.exec(
        line,
      ) ?? [];
    if (!project || project.includes("（")) continue;
    const seconds = Number(value) * { ms: 0.001, s: 1, m: 60 }[unit];
    const key = `${project} ${file}`;
    const { sum = 0, count = 0 } = sums.get(key) ?? {};
    sums.set(key, { sum: sum + seconds, count: count + 1 });
  }
  return Object.fromEntries(
    [...sums]
      .map(([key, { sum, count }]) => [
        key,
        Math.round((sum / count) * 10) / 10,
      ])
      .toSorted(([a], [b]) => a.localeCompare(b, "ja")),
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args[0] === "--times") {
    const log = args
      .slice(1)
      .map((path) => readFileSync(path, "utf8"))
      .join("\n");
    console.log(JSON.stringify(timesOf(log), null, 2));
  } else {
    const [part, count] = args.map(Number);
    if (!(part >= 1 && part <= count))
      throw new Error("使い方：node scripts/e2e-shards.mjs 台の番号 台の数");
    const times = JSON.parse(
      readFileSync(new URL("e2e-times.json", import.meta.url), "utf8"),
    );
    const tests = testsOf(readFileSync(0, "utf8"));
    const parts = splitTests(tests, count, times);
    const mine = parts[part - 1];
    console.error(
      `全部で ${tests.length}件。${parts.map((p, i) => `${i + 1}台目 ${p.tests.length}件（見込み ${p.seconds}秒）`).join("、")}`,
    );
    if (mine.tests.length === 0)
      throw new Error("この台で流す試験が、1件もありません");
    console.log(mine.tests.map(({ line }) => line).join("\n"));
  }
}
