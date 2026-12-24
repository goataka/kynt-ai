// 紹介サイトの機能一覧のページが、作った機能を漏れなく載せているかを確かめる
// 使い方：node scripts/check-features-page.mjs
// 根拠：オーナーの質問（2026-12-24 12:31）「ちなみに、紹介に機能一覧はありますか？」を受けたマネージャーの判断。機能を足した時の載せ漏れを防ぐ
// 確かめること：
// - data-requirements の番号が、業務要件の一覧にある
// - 業務要件のうち、機能の分野（A から I と M）で範囲が「年末」か「済み」のものが、どれかの項目に入っている
// - 「試すなら」の従業員番号が、試しのデータにいる
// - トップページから機能一覧のページへ行ける
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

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

/** 機能一覧に載せなければならない要件の番号 */
export function mustListOf(requirements) {
  return requirements
    .filter(
      (r) =>
        /^[A-IM]-/.test(r.id) && (r.scope === "年末" || r.scope === "済み"),
    )
    .map((r) => r.id);
}

/** 見つけた食い違いを文で返す */
export function problemsOf({ page, requirements, employeeIds, topPage }) {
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
  for (const id of mustListOf(requirements)) {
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
