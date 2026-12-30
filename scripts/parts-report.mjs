// 増えた部品の判定を、2つのリポジトリの main で見つけ、記録のファイルと Slack の知らせを作る（.github/workflows/parts-report.yml）
// 使い方：node scripts/parts-report.mjs <前に報告したコミットの JSON> <出す場所>
//   出す場所に parts/state.json、parts/（日付）-（リポジトリ）-（コミット）.md、notice.md を書く。増えた部品が無ければ何も書かない
// 判定は kynt-ai-team の scripts/parts.mjs（基準は docs/parts-criteria.md）。ここは、どこから見るかと、置く場所だけを決める
// 出どころ：オーナーの指示（2026-12-30 09:30）「新規追加時にレポートは上がるように自動化して。」
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { shortReport } from "kynt-ai-team/scripts/parts.mjs";
import { execMaxBuffer } from "./exec-buffer.mjs";

const reportsUrl = "https://github.com/goataka/kynt-ai/blob/reports/parts";

/** 見る2つのリポジトリと、取り出した場所 */
export const targets = [
  { name: "kynt-ai", dir: "." },
  { name: "kynt-ai-team", dir: "team" },
];

/**
 * リポジトリごとに、前に報告したコミットからの差を判定する。judge(target, base) は報告の文（増えた部品が無ければ空）
 * 前の報告が無いリポジトリは、すべての部品を判定する
 */
export function buildReports({ state, heads, judge, date }) {
  const files = [];
  const notices = [];
  for (const target of targets) {
    const head = heads[target.name];
    const base = state[target.name];
    if (base === head) continue;
    const text = judge(target, base).trim();
    if (!text) continue;
    const file = `${date}-${target.name}-${head.slice(0, 7)}.md`;
    const from = base
      ? `${base.slice(0, 7)} から ${head.slice(0, 7)} まで`
      : `${head.slice(0, 7)} のすべて`;
    files.push({
      file,
      text: `${text}\n\n- **見た範囲**：${target.name} の main の ${from}\n`,
    });
    notices.push(shortReport(text, `${reportsUrl}/${file}`).trim());
  }
  return { files, notice: notices.join("\n\n") };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , stateFile, out] = process.argv;
  const run = (command, args, cwd) =>
    execFileSync(command, args, {
      cwd,
      encoding: "utf8",
      maxBuffer: execMaxBuffer,
      stdio: ["ignore", "pipe", "inherit"],
    });
  const state = existsSync(stateFile)
    ? JSON.parse(readFileSync(stateFile, "utf8"))
    : {};
  const heads = Object.fromEntries(
    targets.map(({ name, dir }) => [
      name,
      run("git", ["rev-parse", "HEAD"], dir).trim(),
    ]),
  );
  const script = fileURLToPath(
    import.meta.resolve("kynt-ai-team/scripts/parts.mjs"),
  );
  const { files, notice } = buildReports({
    state,
    heads,
    date: new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10),
    judge: ({ name, dir }, base) =>
      run(
        "node",
        [
          script,
          "report",
          ...(base ? ["--base", base] : ["--all"]),
          "--title",
          `部品の判定：${name}`,
        ],
        dir,
      ),
  });
  if (files.length === 0) {
    console.log("増えた部品はありません");
    process.exit(0);
  }
  mkdirSync(join(out, "parts"), { recursive: true });
  for (const { file, text } of files)
    writeFileSync(join(out, "parts", file), text);
  writeFileSync(
    join(out, "parts", "state.json"),
    `${JSON.stringify({ ...state, ...heads }, null, 2)}\n`,
  );
  writeFileSync(join(out, "notice.md"), `${notice}\n`);
  console.log(notice);
}
