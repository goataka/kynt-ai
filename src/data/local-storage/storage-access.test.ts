// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * ブラウザの保存に触れる場所を1つにする決まりを確かめる。NF-13
 * 公開版と確認用の版（/preview/）は同じサイトで保存の場所を共有するため、
 * 自分の接頭辞のキーだけを扱う browser-storage.ts の外で、localStorage と sessionStorage を直接使わない
 * すべてを消す clear() は、どこでも使わない（自分のキーだけを消す scopedStorage の clear は、このモジュールの中で作る）
 */

const root = fileURLToPath(new URL("../../../", import.meta.url));
const allowed = "src/data/local-storage/browser-storage.ts";

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    if (!/\.(ts|tsx|js|mjs)$/.test(entry.name)) return [];
    if (/\.test\.(ts|tsx|mjs)$/.test(entry.name)) return [];
    return [path];
  });
}

/** 画面に入るコード。テストと、作る時だけ使うものは除く */
const files = [
  ...sourceFiles(join(root, "src")),
  ...sourceFiles(join(root, "public")),
]
  .map((path) => relative(root, path).split("\\").join("/"))
  .filter((path) => path !== "src/testing" && !path.startsWith("src/testing/"));

describe("ブラウザの保存に触れる場所", () => {
  it("AC-K30 NF-13 localStorage と sessionStorage を直接使うのは browser-storage.ts だけ", () => {
    const found = files.filter(
      (path) =>
        path !== allowed &&
        /\b(localStorage|sessionStorage)\b/.test(
          readFileSync(join(root, path), "utf8"),
        ),
    );
    expect(found).toEqual([]);
  });

  it("AC-K30 NF-13 保存のすべてを消す clear() を使わない", () => {
    const found = files.filter((path) =>
      /(localStorage|sessionStorage|[Ss]torage)\s*(\?\.|\.)\s*clear\s*\(/.test(
        readFileSync(join(root, path), "utf8"),
      ),
    );
    expect(found).toEqual([]);
  });

  it("AC-K30 NF-13 確かめる対象のファイルを読めている", () => {
    expect(files).toContain(allowed);
    expect(files).toContain("src/main.tsx");
  });
});
