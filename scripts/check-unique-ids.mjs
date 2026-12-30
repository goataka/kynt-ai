// 要件、受け入れ基準、法令と機能の対応表、課題、ユースケース、不具合の記録で、番号が重なっていないかを確かめる
// 受け入れ基準の最後の欄に、違う種類の番号（利用者像）が入っていないかも見る
// 使い方：node scripts/check-unique-ids.mjs
// 根拠：不具合 D-036（対応表に L-56 が2行あった）の再発防止と水平展開
import { readdirSync, readFileSync } from "node:fs";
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

/** 1件1ファイルの不具合の記録（RT-16）の置き場 */
export const defectsDir = "docs/records/defects";

/**
 * 1件1ファイルの不具合の記録の、ファイルの名前と見出しの食い違いと、まとめた記録（defects.md）との重なり。
 * files はファイルの名前と中身の組
 */
export function defectFileProblems(files, combined) {
  const combinedIds = new Set(
    combined
      .split("\n")
      .map((line) => /^## (D-\d+) /.exec(line)?.[1])
      .filter((id) => id !== undefined),
  );
  return files.flatMap(({ name, text }) => {
    const nameId = /^(D-\d+)\.md$/.exec(name)?.[1];
    if (!nameId) return [];
    const headingId = /^# (D-\d+) /m.exec(text)?.[1];
    const problems = [];
    if (headingId !== nameId)
      problems.push(
        `${defectsDir}/${name}：見出しの番号がファイルの名前と違う`,
      );
    if (combinedIds.has(nameId))
      problems.push(`${defectsDir}/${name}：defects.md にも同じ番号がある`);
    return problems;
  });
}

/**
 * 受け入れ基準の最後の欄に、利用者像の番号（P-）を書いた行。最後の欄は要件とユースケースの欄で、だれのための基準かは、ユースケースの表から分かる
 * 根拠：従業員のつもりで P-01（経営者）と書くなどの誤りが、2026-12-30 に #685 と #686 で続いた
 */
export const criteriaWithPersona = (markdown) =>
  markdown
    .split("\n")
    .filter((line) => /^\| AC-[A-Z]\d+ .*\bP-\d+[^|]*\|\s*$/.test(line))
    .map((line) => /AC-[A-Z]\d+/.exec(line)[0]);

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
  problems.push(
    ...defectFileProblems(
      readdirSync(defectsDir).map((name) => ({
        name,
        text: readFileSync(`${defectsDir}/${name}`, "utf8"),
      })),
      readFileSync("docs/records/defects.md", "utf8"),
    ),
  );
  if (problems.length > 0) {
    console.error(
      "番号が重なっています。新しい行には、いちばん大きい番号の次を付けてください",
    );
    for (const p of problems) console.error(`- ${p}`);
    process.exit(1);
  }
  const withPersona = criteriaWithPersona(
    readFileSync("docs/requirements/acceptance-criteria.md", "utf8"),
  );
  if (withPersona.length > 0) {
    console.error(
      `受け入れ基準の最後の欄は、要件とユースケース（UC-）の番号です。利用者像の番号（P-）が入っています：${withPersona.join("、")}`,
    );
    process.exit(1);
  }
  console.log(
    "要件、受け入れ基準、対応表、課題、ユースケース、不具合の番号は重なっていません",
  );
}
