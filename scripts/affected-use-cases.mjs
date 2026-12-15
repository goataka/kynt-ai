// 変わったファイルから、影響するユースケースと、通す検証のシナリオと、e2e の絞り込みを決める
// 使い方：git diff --name-only origin/main...HEAD | node scripts/affected-use-cases.mjs [--github]
// --github：GitHub Actions の出力（grep、use_cases）と、実行の要約（Summary）に書く
// 根拠：オーナーの指示（2026-12-15 19:59）「影響がある場合はシナリオ検証がされるようにしてください。」
import { appendFileSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  matches,
  parseUseCases,
  readText,
  unmappedSourceFiles,
  useCasesPath,
} from "./use-cases.mjs";

/** 変わったファイルに当たるユースケース。全部に影響する場所か、一覧のどこにも当たらない src のファイルなら、すべて */
export function affected(markdown, files) {
  const parsed = parseUseCases(markdown);
  const { useCases, sharedPlaces } = parsed;
  const unmapped = unmappedSourceFiles(parsed, files);
  const all =
    unmapped.length > 0 || files.some((f) => matches(f, sharedPlaces));
  const hit = all
    ? useCases
    : useCases.filter((u) => files.some((f) => matches(f, u.places)));
  const scenarios = [...new Set(hit.flatMap((u) => u.scenarios))].sort();
  // Playwright の --grep に渡す。タグは @UC-01 の形で、@UC-1 と @UC-10 を取り違えないよう終わりも決める
  const grep =
    hit.length === 0 ? "" : `@(${hit.map((u) => u.id).join("|")})\\b`;
  return { all, unmapped, useCases: hit, scenarios, grep };
}

export function summary({ all, unmapped = [], useCases, scenarios }) {
  if (useCases.length === 0) {
    return "## 影響するユースケース\n\n無し。すべてのテストを Chrome で通す。\n";
  }
  return [
    "## 影響するユースケース",
    "",
    ...(unmapped.length > 0
      ? [
          `一覧のどこにも当たらないファイル（${unmapped.join("、")}）が変わったので、安全のため、すべてのユースケースに影響があるとする。`,
          "",
        ]
      : all
        ? [
            "全部に影響する場所が変わったので、すべてのユースケースに影響がある。",
            "",
          ]
        : []),
    "| UC | 利用者像 | 検証のシナリオ |",
    "| --- | --- | --- |",
    ...useCases.map(
      (u) =>
        `| ${u.id} | ${u.personas.join("、")} | ${u.scenarios.join("、")} |`,
    ),
    "",
    `リリースの前の検証で通すシナリオ：${scenarios.join("、")}`,
    "",
    "すべてのテストを Chrome で通し、タグの付いたテストを Firefox と Safari でも通す。",
    "",
  ].join("\n");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = readFileSync(0, "utf8")
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
  const result = affected(readText(".", useCasesPath), files);
  const text = summary(result);
  if (process.argv.includes("--github")) {
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `grep=${result.grep}\nuse_cases=${result.useCases.map((u) => u.id).join(",")}\n`,
    );
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
  }
  console.log(text);
}
