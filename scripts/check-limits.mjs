// 紹介ページの「いまできないこと」と「向かない会社」に、もう作り終えた要件を書いたままにしていないかを確かめる
// 使い方：node scripts/check-limits.mjs
// 根拠：不具合 D-048（作った多段の承認や割増の金額を、できないと書いたままだった）の再発防止
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const pagePath = "public/index.html";
export const requirementsPath = "docs/requirements/requirements-list.md";

/** 要件の番号と範囲（年末、後、候補、済み など） */
export function scopesOf(markdown) {
  return new Map(
    markdown.split("\n").flatMap((line) => {
      const cells = line.split("|").map((cell) => cell.trim());
      return /^[A-Z]+-\d+$/.test(cells[1] ?? "") ? [[cells[1], cells[4]]] : [];
    }),
  );
}

/** できないことの項目（data-limit の付いた要素）と、その要件の番号。番号の無い項目は null */
export function limitItemsOf(html) {
  const items = [];
  const pattern = /<li[^>]*class="[^"]*\blimit-item\b[^"]*"[^>]*>/g;
  for (const match of html.matchAll(pattern)) {
    const ids = /data-requirements="([^"]*)"/.exec(match[0])?.[1];
    items.push(ids === undefined ? null : ids.split(/\s+/).filter(Boolean));
  }
  return items;
}

/** 食い違いの文の一覧。無ければ空 */
export function limitProblemsOf(html, requirementsMarkdown) {
  const scopes = scopesOf(requirementsMarkdown);
  const items = limitItemsOf(html);
  if (items.length === 0) {
    return ['できないことの項目（class="limit-item"）が見つかりません'];
  }
  return items.flatMap((ids, index) => {
    if (ids === null || ids.length === 0) {
      return [
        `${index + 1}番目の項目に、data-requirements（要件の番号）がありません`,
      ];
    }
    return ids.flatMap((id) => {
      const scope = scopes.get(id);
      if (scope === undefined)
        return [`${index + 1}番目の項目の ${id} は、要件の一覧にありません`];
      if (scope === "済み") {
        return [
          `${index + 1}番目の項目の ${id} は作り終えています。できないことから外してください`,
        ];
      }
      return [];
    });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const problems = limitProblemsOf(
    readFileSync(pagePath, "utf8"),
    readFileSync(requirementsPath, "utf8"),
  );
  if (problems.length > 0) {
    console.error("紹介ページのできないことが、要件の一覧と食い違っています");
    for (const p of problems) console.error(`- ${p}`);
    process.exit(1);
  }
  console.log("紹介ページのできないことは、要件の一覧と合っています");
}
