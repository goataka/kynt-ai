// 法令と機能の対応表の受け入れ基準に、テストがあるかを確かめる
// 使い方：node scripts/check-compliance-tests.mjs [--summary]
// 対応が「設計で対応」の行の受け入れ基準は、テストの名前に番号が要る（Agent.md の「労働法への準拠」）
// テストが無くてよい基準は、下の exempt に理由と一緒に書く
// --summary：受け入れ基準の全体の数と、テストがある数を Markdown で出す。毎月の準拠の確認と状況の要約で使う
// 根拠：作業記録 2026-12-15（オーナーの指示「チェックなどもGHAに移譲できる部分はそちらをうまく利用してください。」）
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const matrixPath = "docs/compliance/legal-matrix.md";
export const criteriaPath = "docs/requirements/acceptance-criteria.md";
const testDirs = ["src", "e2e", "scripts"];

/** テストが無くてよい基準と、その理由 */
export const exempt = new Map([
  [
    "AC-B14",
    "シフトのCSVの読み込み（要件 B-10 は候補）をまだ作っていない。作る時に外す",
  ],
  [
    "AC-B15",
    "シフトのCSVの読み込み（要件 B-10 は候補）をまだ作っていない。作る時に外す",
  ],
]);

const acPattern = /AC-[A-Z]\d{2,}/g;

/** 対応表のすべての行の、行の番号、受け入れ基準、対応 */
export function matrixRows(markdown) {
  return markdown
    .split("\n")
    .filter((line) => /^\| L-\d+ /.test(line))
    .map((line) => {
      const cells = line.split("|").map((c) => c.trim());
      const [, id, , , , criteria, handling] = cells;
      return { id, criteria: criteria?.match(acPattern) ?? [], handling };
    });
}

/** 対応表の「設計で対応」の行の、行の番号と受け入れ基準を取り出す */
export const designedCriteria = (markdown) =>
  matrixRows(markdown)
    .filter(({ handling }) => handling?.startsWith("設計で対応"))
    .map(({ id, criteria }) => ({ id, criteria }));

/** 欄ごとの形。要件、受け入れ基準、出典は番号を「、」で並べ、「から」で範囲を、最後の「ほか」で残りを書ける。無い時は - */
const listOf = (item) =>
  new RegExp(
    `^(-|${item}( から ${item})?(、${item}( から ${item})?)*( ほか.+)?)$`,
  );
export const cellPatterns = {
  要件: listOf("[A-Z]-\\d{2}"),
  受け入れ基準: listOf("AC-[A-Z]\\d{2,}"),
  確認日: /^\d{4}-\d{2}-\d{2}$/,
  出典: listOf("S-\\d{2}"),
};

/**
 * 対応表の行で、欄の形が合わないもの。列をずらして書いた時に気づけるようにする（不具合 D-040）
 * 表ごとの見出しの行から欄の名前を読み、要件、受け入れ基準、確認日、出典の欄を確かめる
 */
export function malformedCells(markdown) {
  const problems = [];
  let header = [];
  for (const line of markdown.split("\n")) {
    const cells = line.split("|").map((c) => c.trim());
    if (line.startsWith("| ID |")) header = cells;
    if (!/^\| L-\d+ /.test(line)) continue;
    if (cells.length !== header.length) {
      problems.push(`${cells[1]}：欄の数が見出しと違います`);
      continue;
    }
    for (const [name, pattern] of Object.entries(cellPatterns)) {
      const index = header.indexOf(name);
      if (index >= 0 && !pattern.test(cells[index])) {
        problems.push(
          `${cells[1]}：${name}の欄の形が違います（${cells[index].slice(0, 30)}）`,
        );
      }
    }
  }
  return problems;
}

/** 受け入れ基準の一覧から、基準の番号を取り出す */
export function allCriteria(markdown) {
  return [...markdown.matchAll(/^\| (AC-[A-Z]\d{2,}) \|/gm)].map((m) => m[1]);
}

function testFiles(dir) {
  const files = [];
  for (const name of readdirSync(dir)) {
    if (name === "node_modules") continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) files.push(...testFiles(path));
    else if (/\.(test|spec)\.(m?[jt]sx?)$/.test(name)) files.push(path);
  }
  return files;
}

/** テストのファイルに出てくる基準の番号 */
export function testedCriteria() {
  const found = new Set();
  for (const dir of testDirs) {
    for (const file of testFiles(dir)) {
      for (const m of readFileSync(file, "utf8").matchAll(acPattern))
        found.add(m[0]);
    }
  }
  return found;
}

/** 対応表にあるのに、受け入れ基準の表に行が無いもの。行が無いと、公開の基準7（受け入れ基準のテスト）でも見つからない */
export function missingInTable(rows, all) {
  return rows.flatMap(({ id, criteria }) =>
    criteria.filter((ac) => !all.includes(ac)).map((ac) => `${id} ${ac}`),
  );
}

/** 対応表の基準のうち、テストが無く、理由も無いもの */
export function missingTests(rows, tested, exemptions = exempt) {
  const missing = [];
  for (const { id, criteria } of rows) {
    for (const ac of criteria) {
      if (!tested.has(ac) && !exemptions.has(ac)) missing.push(`${id} ${ac}`);
    }
  }
  return missing;
}

/** 試験があるのに、無くてよい一覧に残っている基準。残すと、後で試験が無くなっても気づけない（#683 のレビュー） */
export const staleExemptions = (tested, exemptions = exempt) =>
  [...exemptions.keys()].filter((ac) => tested.has(ac));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const malformed = malformedCells(readFileSync(matrixPath, "utf8"));
  if (malformed.length > 0) {
    console.error("法令と機能の対応表に、欄の形が違う行があります");
    for (const m of malformed) console.error(`- ${m}`);
    process.exit(1);
  }
  const matrix = readFileSync(matrixPath, "utf8");
  const rows = designedCriteria(matrix);
  // 番号の書き間違いは、「一部だけ対応」などの行でも起きるので、すべての行で見る（版 0.12.0 の振り返りの RT-42）
  const noRow = missingInTable(
    matrixRows(matrix),
    allCriteria(readFileSync(criteriaPath, "utf8")),
  );
  if (noRow.length > 0) {
    console.error(
      `対応表の基準で、受け入れ基準の表に行が無いものがあります：${noRow.join("、")}`,
    );
    process.exit(1);
  }
  const tested = testedCriteria();
  const stale = staleExemptions(tested);
  if (stale.length > 0) {
    console.error(
      `試験があるので、scripts/check-compliance-tests.mjs の exempt から外します：${stale.join("、")}`,
    );
    process.exit(1);
  }
  const missing = missingTests(rows, tested);
  if (process.argv.includes("--summary")) {
    const all = allCriteria(readFileSync(criteriaPath, "utf8"));
    const untested = all.filter((ac) => !tested.has(ac));
    console.log(
      `- **受け入れ基準**：${all.length}件。テストの名前に番号があるもの ${all.length - untested.length}件`,
    );
    console.log(`- **テストが無い基準**：${untested.join("、") || "なし"}`);
    console.log(
      `- **対応表で、テストも理由も無い基準**：${missing.join("、") || "なし"}`,
    );
  }
  if (missing.length > 0) {
    console.error(
      `法令と機能の対応表で、テストが無い基準が ${missing.length} 件あります`,
    );
    for (const m of missing) console.error(`- ${m}`);
    console.error(
      `テストを足すか、理由があれば scripts/check-compliance-tests.mjs の exempt に書く`,
    );
    process.exit(1);
  }
  if (!process.argv.includes("--summary"))
    console.log("対応表の受け入れ基準には、すべてテストがあります");
}
