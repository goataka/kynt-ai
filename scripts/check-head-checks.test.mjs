import { describe, expect, it } from "vitest";
import { failingChecks } from "./check-head-checks.mjs";

const run = (name, conclusion, started_at, status = "completed") => ({
  name,
  conclusion,
  started_at,
  status,
});
const passing = [
  run("check", "success", "1"),
  run("e2e", "success", "1"),
  run("gitleaks", "success", "1"),
];

describe("PR の先頭の確かめの最新の実行", () => {
  it("D-075 「PRの記録」の最新の実行が落ちていれば、前に飛ばされた実行があっても通っていないとする", () => {
    expect(
      failingChecks([
        ...passing,
        run("PRの記録", "skipped", "1"),
        run("PRの記録", "failure", "2"),
      ]),
    ).toEqual(["PRの記録：最新の実行が failure です"]);
  });

  it("D-081 飛ばされた実行が後に始まっていても、中身を確かめた最新の実行で決める", () => {
    const skippedLast = run("PRの記録", "skipped", "3");
    expect(
      failingChecks([...passing, run("PRの記録", "success", "2"), skippedLast]),
    ).toEqual([]);
    expect(
      failingChecks([...passing, run("PRの記録", "failure", "2"), skippedLast]),
    ).toEqual(["PRの記録：最新の実行が failure です"]);
  });

  it("必ず要る確かめが飛ばされただけなら、通っていないとする", () => {
    expect(
      failingChecks([...passing, run("PRの記録", "skipped", "1")]),
    ).toEqual(["PRの記録：最新の実行が skipped です"]);
  });

  it("最新の実行がすべて通っていれば、何も返さない。ほかの確かめの skipped は問わない", () => {
    expect(
      failingChecks([
        ...passing,
        run("PRの記録", "failure", "1"),
        run("PRの記録", "success", "2"),
        run("preview-site", "skipped", "1"),
      ]),
    ).toEqual([]);
  });

  it("ほかの確かめが落ちていれば知らせ、必ず要る確かめが無ければ無いと出す", () => {
    expect(
      failingChecks([
        run("check", "success", "1"),
        run("gitleaks", "success", "1"),
        run("PRの記録", "success", "1"),
        run("target", "failure", "1"),
      ]),
    ).toEqual(["e2e：実行がありません", "target：最新の実行が failure です"]);
  });
});
