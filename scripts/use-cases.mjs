// 利用者像ごとのユースケースの一覧（docs/requirements/use-cases.md）を読む部品
// check-use-cases.mjs（一覧と e2e のタグの食い違い）と affected-use-cases.mjs（変更が響くユースケース）で使う
// 根拠：オーナーの指示（2026-12-15 19:59）「ペルソナ毎にユースケースを定義して、影響がある場合はシナリオ検証がされるようにしてください。」
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

export const useCasesPath = "docs/requirements/use-cases.md";
export const personasPath = "docs/requirements/personas.md";
export const scenariosPath = "docs/verification-scenarios.md";
export const e2eDir = "e2e";

const codeSpans = (text) => [...text.matchAll(/`([^`]+)`/g)].map((m) => m[1]);

/** 一覧の表の行と、全部に影響する場所を取り出す */
export function parseUseCases(markdown) {
  const useCases = [];
  for (const line of markdown.split("\n")) {
    if (!/^\| UC-\d+ /.test(line)) continue;
    const cells = line.split("|").map((c) => c.trim());
    const [, id, persona, , , , scenarios, places] = cells;
    useCases.push({
      id,
      personas: persona.match(/P-\d+/g) ?? [],
      scenarios: scenarios.match(/V-\d+/g) ?? [],
      places: codeSpans(places),
    });
  }
  const shared = markdown.split(/^## 全部に影響する場所$/m)[1] ?? "";
  const sharedPlaces = codeSpans(shared.split(/^## /m)[0]);
  return { useCases, sharedPlaces };
}

/** `*` は1つの階層の中、`**` はその下のすべてに当たる */
export function globToRegExp(glob) {
  const pattern = glob
    .split("**")
    .map((part) =>
      part
        .split("*")
        .map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
        .join("[^/]*"),
    )
    .join(".*");
  return new RegExp(`^${pattern}$`);
}

export const matches = (file, globs) =>
  globs.some((glob) => globToRegExp(glob).test(file));

/** e2e のテストに付いた @UC- と @P- のタグを、ファイルごとに取り出す */
export function tagsIn(source) {
  return [...source.matchAll(/"@((?:UC|P)-\d+)"/g)].map((m) => m[1]);
}

export function readE2eTags(root = ".") {
  const dir = join(root, e2eDir);
  return readdirSync(dir)
    .filter((name) => name.endsWith(".spec.ts"))
    .map((name) => ({
      file: `${e2eDir}/${name}`,
      tags: tagsIn(readFileSync(join(dir, name), "utf8")),
    }));
}

export const readText = (root, path) => readFileSync(join(root, path), "utf8");
