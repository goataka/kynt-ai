// ユースケースの一覧と、検証のシナリオと、e2e のタグが食い違っていないかを確かめる
// 使い方：node scripts/check-use-cases.mjs（pnpm lint の lint:use-cases）
// - どのユースケースにも、タグの付いた e2e のテストが1つ以上ある
// - タグのユースケースと利用者像が、一覧と利用者像にある
// - ユースケースの利用者像と検証のシナリオの番号が、それぞれの文書にある
// - 影響する場所のパスが、リポジトリにある
// - 受け入れ基準の「要件」の欄に書いたユースケースが、一覧にある
// - ユースケースの一覧に、受け入れ基準の番号を書いていない（同じ対応を2か所に書くと食い違うため）
// - src のファイルが、どこかのユースケースか、全部に影響する場所か、影響を見ない場所に当たる
// 根拠：オーナーの指示（2026-12-15 19:59）「影響がある場合はシナリオ検証がされるようにしてください。」
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  criteriaPath,
  globToRegExp,
  parseUseCases,
  personasPath,
  readE2eTags,
  readText,
  scenariosPath,
  unmappedSourceFiles,
  useCasesPath,
} from "./use-cases.mjs";

function listFiles(root, dir = "") {
  const out = [];
  for (const name of readdirSync(join(root, dir))) {
    if (name === "node_modules" || name.startsWith(".git")) continue;
    if (name === "dist" || name === "coverage") continue;
    const path = dir ? `${dir}/${name}` : name;
    if (statSync(join(root, path)).isDirectory())
      out.push(...listFiles(root, path));
    else out.push(path);
  }
  return out;
}

export function problems({
  useCasesMarkdown,
  personasMarkdown,
  scenariosMarkdown,
  criteriaMarkdown,
  e2eTags,
  files,
}) {
  const parsed = parseUseCases(useCasesMarkdown);
  const { useCases, sharedPlaces, ignoredPlaces } = parsed;
  const found = [];
  const ids = new Set(useCases.map((u) => u.id));
  const personas = new Set(
    personasMarkdown.match(/^\| P-\d+ /gm)?.map((s) => s.slice(2, -1)),
  );
  const scenarios = new Set(
    scenariosMarkdown.match(/^\| V-\d+ /gm)?.map((s) => s.slice(2, -1)),
  );
  const tagged = new Set(e2eTags.flatMap((t) => t.tags));
  if (useCases.length === 0)
    found.push(`${useCasesPath} にユースケースがありません`);
  for (const u of useCases) {
    if (!tagged.has(u.id))
      found.push(`${u.id}：タグ "@${u.id}" の付いた e2e のテストがありません`);
    if (u.personas.length === 0) found.push(`${u.id}：利用者像がありません`);
    for (const p of u.personas)
      if (!personas.has(p)) found.push(`${u.id}：${p} は利用者像にありません`);
    if (u.scenarios.length === 0)
      found.push(`${u.id}：検証のシナリオがありません`);
    for (const v of u.scenarios)
      if (!scenarios.has(v))
        found.push(`${u.id}：${v} は検証のシナリオにありません`);
    if (u.places.length === 0) found.push(`${u.id}：影響する場所がありません`);
  }
  for (const [, id, rest] of criteriaMarkdown.matchAll(
    /^\| (AC-[A-Z]\d+) \|(.*)$/gm,
  )) {
    // 最後の欄が「要件」。条件や結果の文に出る番号は見ない
    const last = rest.split("|").at(-2) ?? "";
    for (const uc of last.match(/UC-\d+/g) ?? [])
      if (!ids.has(uc)) found.push(`${id}：${uc} は一覧にありません`);
  }
  for (const [row, id] of useCasesMarkdown.matchAll(/^\| (UC-\d+) \|.*$/gm))
    if (/AC-[A-Z]\d+/.test(row))
      found.push(
        `${id}：受け入れ基準の番号は、一覧でなく ${criteriaPath} の「要件」の欄に ${id} と書きます`,
      );
  for (const file of unmappedSourceFiles(parsed, files))
    found.push(
      `${file}：どのユースケースにも、全部に影響する場所にも、影響を見ない場所にも当たりません`,
    );
  for (const glob of [
    ...useCases.flatMap((u) => u.places),
    ...sharedPlaces,
    ...ignoredPlaces,
  ]) {
    if (!files.some((f) => globToRegExp(glob).test(f)))
      found.push(`影響する場所の ${glob} に当たるファイルがありません`);
  }
  for (const { file, tags } of e2eTags) {
    for (const tag of tags) {
      if (tag.startsWith("UC-") && !ids.has(tag))
        found.push(`${file}：@${tag} は一覧にありません`);
      if (tag.startsWith("P-") && !personas.has(tag))
        found.push(`${file}：@${tag} は利用者像にありません`);
    }
  }
  return found;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = ".";
  const found = problems({
    useCasesMarkdown: readText(root, useCasesPath),
    personasMarkdown: readText(root, personasPath),
    scenariosMarkdown: readText(root, scenariosPath),
    criteriaMarkdown: readText(root, criteriaPath),
    e2eTags: readE2eTags(root),
    files: listFiles(root).filter((f) => existsSync(f)),
  });
  if (found.length > 0) {
    console.error(
      `ユースケースの一覧の食い違い（${useCasesPath}）：\n${found.map((f) => `- ${f}`).join("\n")}`,
    );
    process.exit(1);
  }
}
