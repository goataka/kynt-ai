import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * 判定していない部品を取ってきて動かす書き方の行番号。npx は、`--no` が無いと、作業場所に無い部品を npm から取ってきて動かす
 * `--no` の後に `--` が無いと、動かす道具への指定（`--write` など）を npx が飲み込み、何もせずに成功で終わる。不具合の記録 D-093
 * `pnpm exec` は、足りない部品があると止まるので使ってよい
 */
function fetchingLines(text) {
  const lines = text.replaceAll(/^\s*(\/\/|\*|\/\*|#).*$/gm, "").split("\n");
  return lines.flatMap((line, i) => {
    // 引数は、次の行に続くことがある
    const near = lines.slice(i, i + 5).join(" ");
    const calls =
      /\bnpx\b(?!["'`,\s[]*--no\b["'`,\s]*--["'`,\s])|\bpnpx\b|\bbunx\b|\b(?:pnpm|yarn)\b["'`,\s[]*dlx\b|\bnpm\b["'`,\s[]*(?:exec|x)\b/;
    const at = near.search(calls);
    return at !== -1 && at < line.length ? [i + 1] : [];
  });
}

describe("作業の道具と CI が、判定していない部品を取ってこない（D-093）", () => {
  it.each([
    ['run("npx", ["prettier", "--write"]);', [1]],
    ['run("npx", [\n  "vitest",\n]);', [1]],
    ["run: npx playwright install", [1]],
    ["run: pnpm dlx prettier .", [1]],
    ["run: npm exec prettier", [1]],
    ['run("npx", ["--no", "prettier", "--write"]);', [1]],
    ["run: npx --no prettier --write .", [1]],
    ['run("npx", ["--no", "--", "prettier"]);', []],
    ['run("npx", [\n  "--no",\n  "--",\n  "prettier",\n]);', []],
    ["run: npx --no -- prettier .", []],
    ["run: pnpm exec prettier .", []],
    ["// npx は使わない", []],
  ])("%j の取ってくる行は %j", (text, expected) => {
    expect(fetchingLines(text)).toEqual(expected);
  });

  it("この書き方で、道具への指定が渡り、ファイルが書き換わる", () => {
    const dir = mkdtempSync(join(tmpdir(), "npx-"));
    const file = join(dir, "a.json");
    try {
      writeFileSync(file, '{"a":\n1}');
      execFileSync("npx", ["--no", "--", "prettier", "--write", file], {
        stdio: "ignore",
      });
      expect(readFileSync(file, "utf8")).toBe('{ "a": 1 }\n');
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  it("package.json、scripts、CI、コミットの前の確かめに、取ってくる書き方が無い", () => {
    const files = execFileSync(
      "git",
      ["ls-files", "package.json", "scripts", ".github", ".husky"],
      { encoding: "utf8" },
    )
      .split("\n")
      .filter((path) =>
        /(\.m?js|\.ya?ml|\.json|\.sh|^\.husky\/[\w-]+)$/.test(path),
      )
      .filter((path) => !path.endsWith("no-npx-fetch-in-kynt-ai.test.mjs"));
    expect(files.length).toBeGreaterThan(30);
    expect(
      files.flatMap((path) =>
        fetchingLines(readFileSync(path, "utf8")).map((n) => `${path}:${n}`),
      ),
    ).toEqual([]);
  });
});
