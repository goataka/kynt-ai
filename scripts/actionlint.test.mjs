import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { argsOf, verified } from "./actionlint.mjs";

describe("公式の actionlint", () => {
  it("台帳の sha256 と同じ中身だけを使う", () => {
    const bytes = Buffer.from("actionlint");
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    expect(verified(bytes, sha256)).toBe(bytes);
    expect(() => verified(Buffer.from("別のもの"), sha256)).toThrow(
      "台帳と違います",
    );
  });

  it("前の部品と同じ範囲を見る。渡されたファイルは、今の場所からの名前にする", () => {
    expect(argsOf(["/repo/.github/workflows/ci.yml"], "/repo")).toEqual([
      "-shellcheck=",
      "-pyflakes=",
      ".github/workflows/ci.yml",
    ]);
  });

  it("台帳に、版の入った公式の URL と sha256 がある", () => {
    const tool = JSON.parse(
      readFileSync("docs/parts/ledger.json", "utf8"),
    ).binaries.find((b) => b.name === "actionlint");
    expect(tool.url).toContain(
      `https://github.com/rhysd/actionlint/releases/download/v${tool.version}/`,
    );
    expect(tool.sha256).toMatch(/^[0-9a-f]{64}$/);
  });
});
