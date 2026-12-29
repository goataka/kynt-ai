// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { jobLog } from "./job-log.mjs";

const refuse = (stderr) =>
  Object.assign(new Error("Command failed"), { stderr });

describe("仕事のログを読む", () => {
  it("新しい gh では、制御文字のあるログも読む（D-086）", () => {
    const run = (_command, args) => {
      if (!args.includes("--allow-escape-sequences"))
        throw refuse("the response contains terminal escape sequences");
      return "\u001b[32m233 passed\u001b[0m";
    };
    expect(jobLog(run, "o/r", 1)).toContain("233 passed");
  });

  it("印を知らない古い gh では、印なしで読む", () => {
    const run = (_command, args) => {
      if (args.includes("--allow-escape-sequences"))
        throw refuse("unknown flag: --allow-escape-sequences\n");
      return args.at(-1);
    };
    expect(jobLog(run, "o/r", 7)).toBe("repos/o/r/actions/jobs/7/logs");
  });

  it("ほかの理由で読めない時は、読み直さずに止まる", () => {
    let calls = 0;
    const run = () => {
      calls += 1;
      throw refuse("gh: Not Found (HTTP 404)");
    };
    expect(() => jobLog(run, "o/r", 1)).toThrow("Command failed");
    expect(calls).toBe(1);
  });

  it("ログを直に読むスクリプトが無い", () => {
    const direct = readdirSync("scripts")
      .filter((f) => /\.mjs$/.test(f) && !/\.test\.mjs$/.test(f))
      .filter((f) => f !== "job-log.mjs")
      .filter((f) =>
        /["'`][^"'`\n]*actions\/jobs\/\$\{[^}]+\}\/logs/.test(
          readFileSync(`scripts/${f}`, "utf8"),
        ),
      );
    expect(direct).toEqual([]);
  });
});
