// スマートフォンの幅のことを決めた受け入れ基準に、e2e の試験があるかを確かめる
// 使い方：node scripts/check-phone-criteria.mjs
// 根拠：D-077。AC-K90（スマートフォンの幅で勤務パターンの欄を広く取る）を、幅を測らない単体の試験だけで入れ、欄が広くなっていないまま出かけた
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const criteriaPath = "docs/requirements/acceptance-criteria.md";
export const e2eDir = "e2e";

/** 条件か期待する結果に「スマートフォン」とある受け入れ基準の番号 */
export function phoneCriteria(markdown) {
  return markdown.split("\n").flatMap((line) => {
    const cells = line.split("|").map((cell) => cell.trim());
    const id = cells[1] ?? "";
    return /^AC-[A-Z]\d+$/.test(id) && /スマートフォン/.test(line) ? [id] : [];
  });
}

/** e2e の試験のファイル（.spec.ts）のどれにも番号が出てこない基準。無ければ空。共通の部品（helpers.ts）の説明に出てくるだけでは数えない */
export function criteriaWithoutE2e(ids, e2eTexts) {
  return ids.filter(
    (id) => !e2eTexts.some((text) => new RegExp(`${id}(?!\\d)`).test(text)),
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const texts = readdirSync(e2eDir)
    .filter((name) => name.endsWith(".spec.ts"))
    .map((name) => readFileSync(join(e2eDir, name), "utf8"));
  const missing = criteriaWithoutE2e(
    phoneCriteria(readFileSync(criteriaPath, "utf8")),
    texts,
  );
  if (missing.length > 0) {
    console.error(
      "スマートフォンの幅の受け入れ基準に、e2e の試験がありません（幅を測る試験を e2e/mobile.spec.ts などに足す）：",
    );
    for (const id of missing) console.error(`- ${id}`);
    process.exit(1);
  }
  console.log(
    "スマートフォンの幅の受け入れ基準には、すべて e2e の試験があります",
  );
}
