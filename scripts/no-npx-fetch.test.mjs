import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

/**
 * 判定していない部品を取ってきて動かす書き方の行番号。npx は、`--no` が無いと、作業場所に無い部品を npm から取ってきて動かす
 * 不具合の記録 D-093。`pnpm exec` は、足りない部品があると止まるので使ってよい
 */
function fetchingLines(text) {
  const lines = text.replaceAll(/^\s*(\/\/|\*|\/\*|#).*$/gm, "").split("\n");
  return lines.flatMap((line, i) => {
    // 引数は、次の行に続くことがある
    const near = lines.slice(i, i + 3).join(" ");
    const calls =
      /\bnpx\b(?!["'`,\s[]*--no\b)|\bpnpx\b|\bbunx\b|\b(?:pnpm|yarn)\b["'`,\s[]*dlx\b|\bnpm\b["'`,\s[]*(?:exec|x)\b/;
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
    ['run("npx", ["--no", "prettier"]);', []],
    ['run("npx", [\n  "--no",\n  "prettier",\n]);', []],
    ["run: npx --no prettier .", []],
    ["run: pnpm exec prettier .", []],
    ["// npx は使わない", []],
  ])("%j の取ってくる行は %j", (text, expected) => {
    expect(fetchingLines(text)).toEqual(expected);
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
      .filter((path) => !path.endsWith("no-npx-fetch.test.mjs"));
    expect(files.length).toBeGreaterThan(30);
    expect(
      files.flatMap((path) =>
        fetchingLines(readFileSync(path, "utf8")).map((n) => `${path}:${n}`),
      ),
    ).toEqual([]);
  });
});
