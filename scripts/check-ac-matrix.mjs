// 受け入れ基準の要件が対応表の行にある時、その行の受け入れ基準の欄に、その基準が載っているかを確かめる
// 使い方：node scripts/check-ac-matrix.mjs
// 根拠：版 0.7.0 の振り返りの RT-17。欠勤の数え方の AC-A14（D-054）が、要件 A-10 の L-61 に載らないまま出かけた
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const matrixPath = "docs/compliance/legal-matrix.md";
export const criteriaPath = "docs/requirements/acceptance-criteria.md";

/**
 * 確かめを入れた時（2026-12-24）に、法令の行に載っていなかった基準。
 * 画面の出し方など、法令の求めることそのものではない基準が多い。新しい基準はここに足さず、対応表の行に載せる
 */
export const baseline = new Set(
  "AC-B06 AC-B07 AC-B08 AC-B14 AC-B36 AC-C02 AC-C19 AC-C36 AC-D14 AC-D15 AC-D19 AC-E03 AC-E13 AC-E25 AC-F14 AC-F24 AC-F33 AC-G03 AC-G14 AC-G15 AC-G16 AC-H02 AC-H04 AC-H05 AC-H10 AC-H11 AC-H13 AC-H15 AC-H20 AC-K04 AC-K53 AC-K62 AC-K66 AC-M02 AC-M03 AC-M05".split(
    " ",
  ),
);

const cells = (line) => line.split("|").map((cell) => cell.trim());
const requirementIds = (text) => new Set(text.match(/\b[A-Z]-\d+/g) ?? []);

/** 「AC-A01 から AC-A07」のような範囲も開いて、受け入れ基準の番号の集まりにする */
export function criteriaIn(text) {
  const found = new Set();
  for (const m of text.matchAll(/AC-([A-Z])(\d+)(?:\s*から\s*AC-\1(\d+))?/g)) {
    const from = Number(m[2]);
    const to = Number(m[3] ?? m[2]);
    for (let n = from; n <= to; n += 1)
      found.add(`AC-${m[1]}${String(n).padStart(2, "0")}`);
  }
  return found;
}

/** 受け入れ基準の番号と、その要件の欄 */
export function criteriaRequirements(markdown) {
  const map = new Map();
  for (const line of markdown.split("\n")) {
    const c = cells(line);
    if (/^AC-[A-Z]\d+$/.test(c[1] ?? "")) map.set(c[1], c[4] ?? "");
  }
  return map;
}

/** 対応表の行の番号、要件、受け入れ基準 */
export function matrixRows(markdown) {
  return markdown.split("\n").flatMap((line) => {
    const c = cells(line);
    return /^L-\d+$/.test(c[1] ?? "")
      ? [
          {
            id: c[1],
            requirements: requirementIds(c[4] ?? ""),
            criteria: criteriaIn(c[5] ?? ""),
          },
        ]
      : [];
  });
}

/** 食い違いの文の一覧。無ければ空 */
export function missingCriteria(
  criteriaMarkdown,
  matrixMarkdown,
  allowed = baseline,
) {
  const rows = matrixRows(matrixMarkdown);
  const problems = [];
  for (const [id, requirementText] of criteriaRequirements(criteriaMarkdown)) {
    if (allowed.has(id)) continue;
    const requirements = requirementIds(requirementText);
    const related = rows.filter((row) =>
      [...requirements].some((r) => row.requirements.has(r)),
    );
    if (related.length === 0 || related.some((row) => row.criteria.has(id)))
      continue;
    problems.push(
      `${id}（要件 ${[...requirements].join("、")}）が、対応表の ${related.map((r) => r.id).join("、")} の受け入れ基準に載っていません`,
    );
  }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const problems = missingCriteria(
    readFileSync(criteriaPath, "utf8"),
    readFileSync(matrixPath, "utf8"),
  );
  if (problems.length > 0) {
    console.error(
      "受け入れ基準が対応表に載っていません（法令の行に関わる基準は、その行に足す）：",
    );
    for (const p of problems) console.error(`- ${p}`);
    process.exit(1);
  }
  console.log("受け入れ基準は、関わる対応表の行に載っています");
}
