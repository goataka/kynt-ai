import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { callsWithoutMaxBuffer } from "./exec-buffer.mjs";

describe("外のコマンドの出力の上限（D-037）", () => {
  it("maxBuffer の無い呼び出しを見つける", () => {
    const source = [
      'execFileSync("gh", ["api", path], { encoding: "utf8" });',
      'execFileSync("git", args, { encoding: "utf8", maxBuffer: execMaxBuffer });',
    ].join("\n");
    expect(callsWithoutMaxBuffer(source)).toEqual([1]);
  });

  it("scripts のどの execFileSync も maxBuffer を渡す", () => {
    const dir = "scripts";
    const missing = readdirSync(dir)
      .filter((name) => name.endsWith(".mjs") && !name.endsWith(".test.mjs"))
      .filter((name) => name !== "exec-buffer.mjs")
      .flatMap((name) =>
        callsWithoutMaxBuffer(readFileSync(join(dir, name), "utf8")).map(
          (line) => `${name}:${line}`,
        ),
      );
    expect(missing).toEqual([]);
  });
});
