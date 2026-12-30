// 紹介サイトの機能一覧のページが、作った機能を漏れなく載せているかを確かめる
// 使い方：node scripts/check-features-page.mjs
// 根拠：オーナーの質問（2026-12-24 12:31）「ちなみに、紹介に機能一覧はありますか？」を受けたマネージャーの判断。機能を足した時の載せ漏れを防ぐ
// 確かめること：
// - data-requirements の番号が、業務要件の一覧にある
// - 業務要件のうち、機能の分野（A から I と M）で、範囲が「年末」か「済み」のものと、テストのある受け入れ基準が付いたもの（範囲が「候補」のまま作った機能を含む）が、どれかの項目に入っている
// - 「試すなら」の従業員番号が、試しのデータにいる
// - 項目の要件が作ってある（範囲が「年末」か「済み」か、テストのある受け入れ基準が付いている）。候補のままの機能を載せない（D-066）
// - 項目ごとに、テストのある受け入れ基準が付いた要件が1つはある（D-066）
// - 「試すなら」のタブを、その人が開けることは src/ui/features-page.test.tsx で確かめる（D-066）
// - トップページから機能一覧のページへ行ける
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { criteriaPath, testedCriteria } from "./check-compliance-tests.mjs";

export const featuresPagePath = "public/about/features/index.html";
export const requirementsPath = "docs/requirements/requirements-list.md";
export const topPagePath = "public/index.html";
export const dataPath = "src/demo/test-data.json";

/** 業務要件の一覧の、番号と範囲 */
export function requirementsOf(markdown) {
  return [
    ...markdown.matchAll(/^\| ([A-Z]+-\d+) \|[^|]*\|[^|]*\| ([^|]+) \|/gm),
  ].map((m) => ({ id: m[1], scope: m[2].trim() }));
}

/** テストのある受け入れ基準が付いた要件の番号。作った機能の印にする */
export function testedRequirementsOf(criteriaMarkdown, tested) {
  const ids = new Set();
  for (const line of criteriaMarkdown.split("\n")) {
    const id = line.match(/^\| (AC-[A-Z]\d{2,}) \|/)?.[1];
    if (id === undefined || !tested.has(id)) continue;
    for (const requirement of line
      .split("|")
      .at(-2)
      .match(/\b[A-Z]+-\d{2}\b/g) ?? []) {
      ids.add(requirement);
    }
  }
  return ids;
}

/** 機能一覧に載せなければならない要件の番号 */
export function mustListOf(requirements, testedRequirements = new Set()) {
  return requirements
    .filter(
      (r) =>
        /^[A-IM]-/.test(r.id) &&
        (r.scope === "年末" ||
          r.scope === "済み" ||
          testedRequirements.has(r.id)),
    )
    .map((r) => r.id);
}

/** 見つけた食い違いを文で返す */
export function problemsOf({
  page,
  requirements,
  employeeIds,
  topPage,
  testedRequirements = new Set(),
}) {
  const problems = [];
  const known = new Set(requirements.map((r) => r.id));
  const listed = new Set(
    [...page.matchAll(/data-requirements="([^"]+)"/g)].flatMap((m) =>
      m[1].split(/\s+/),
    ),
  );
  for (const id of listed) {
    if (!known.has(id))
      problems.push(`機能一覧の ${id} が、業務要件の一覧に無い`);
  }
  const scopeOf = new Map(requirements.map((r) => [r.id, r.scope]));
  const built = (id) =>
    scopeOf.get(id) === "年末" ||
    scopeOf.get(id) === "済み" ||
    testedRequirements.has(id);
  for (const id of listed) {
    if (known.has(id) && !built(id))
      problems.push(
        `機能一覧の ${id} は、まだ作っていない（範囲が「${scopeOf.get(id)}」で、テストのある受け入れ基準も無い）`,
      );
  }
  for (const m of page.matchAll(
    /data-requirements="([^"]+)">\s*<h3>([^<]*)<\/h3>/g,
  )) {
    if (!m[1].split(/\s+/).some((id) => testedRequirements.has(id)))
      problems.push(
        `機能一覧の「${m[2]}」（${m[1]}）に、テストのある受け入れ基準が無い`,
      );
  }
  for (const id of mustListOf(requirements, testedRequirements)) {
    if (!listed.has(id)) problems.push(`作った機能 ${id} が、機能一覧に無い`);
  }
  const employees = new Set(employeeIds);
  for (const m of page.matchAll(/class="feature-try">([^<]*)</g)) {
    for (const id of m[1].match(/E\d{3}/g) ?? []) {
      if (!employees.has(id))
        problems.push(`「試すなら」の ${id} が、試しのデータにいない`);
    }
  }
  if (!topPage.includes('href="about/features/"')) {
    problems.push("トップページから機能一覧のページへのリンクが無い");
  }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const read = (path) => readFileSync(path, "utf8");
  const data = JSON.parse(read(dataPath));
  const problems = problemsOf({
    page: read(featuresPagePath),
    requirements: requirementsOf(read(requirementsPath)),
    employeeIds: data.collections.employees.map((e) => e.id),
    topPage: read(topPagePath),
    testedRequirements: testedRequirementsOf(
      read(criteriaPath),
      testedCriteria(),
    ),
  });
  if (problems.length > 0) {
    for (const p of problems) console.error(p);
    console.error(
      "機能一覧のページ（public/about/features/index.html）を直してください",
    );
    process.exit(1);
  }
  console.log("機能一覧のページは、作った機能をすべて載せています");
}
