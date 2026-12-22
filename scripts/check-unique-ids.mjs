// 要件、受け入れ基準、法令と機能の対応表、課題、ユースケース、不具合の記録で、番号が重なっていないかを確かめる
// 使い方：node scripts/check-unique-ids.mjs
// 根拠：不具合 D-036（対応表に L-56 が2行あった）の再発防止と水平展開
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** 確かめる文書と、行の頭の番号の形。番号は最初の取り出しの組 */
export const targets = [
  { path: "docs/compliance/legal-matrix.md", pattern: /^\| (L-\d+) / },
  {
    path: "docs/requirements/requirements-list.md",
    pattern: /^\| ([A-Z]+-\d+) /,
  },
  {
    path: "docs/requirements/acceptance-criteria.md",
    pattern: /^\| (AC-[A-Z]\d+) /,
  },
  // 課題の一覧の行だけを見る。要件と課題の対応の表も U- で始まるため、利用者の列（P-）のある行に絞る
  { path: "docs/requirements/personas.md", pattern: /^\| (U-\d+) \| P-/ },
  { path: "docs/requirements/use-cases.md", pattern: /^\| (UC-\d+) / },
  { path: "docs/records/defects.md", pattern: /^## (D-\d+) / },
];

/** 文書の中で、2つ以上の行にある番号 */
export function duplicateIds(markdown, pattern) {
  const ids = markdown
    .split("\n")
    .map((line) => pattern.exec(line)?.[1])
    .filter((id) => id !== undefined);
  return [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const problems = targets.flatMap(({ path, pattern }) =>
    duplicateIds(readFileSync(path, "utf8"), pattern).map(
      (id) => `${path}：${id}`,
    ),
  );
  if (problems.length > 0) {
    console.error(
      "番号が重なっています。新しい行には、いちばん大きい番号の次を付けてください",
    );
    for (const p of problems) console.error(`- ${p}`);
    process.exit(1);
  }
  console.log(
    "要件、受け入れ基準、対応表、課題、ユースケース、不具合の番号は重なっていません",
  );
}
