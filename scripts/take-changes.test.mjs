import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { gitIn, squashHeads, whyNotTake } from "./take-changes.mjs";

/** main に a と b のあるリポジトリ。更新のブランチは、main から a か b の1行を変える */
function setup() {
  const dir = mkdtempSync(join(tmpdir(), "take-"));
  const git = gitIn(dir);
  const write = (name, text) => writeFileSync(join(dir, name), text);
  const read = (name) => readFileSync(join(dir, name), "utf8");
  const commit = (name, text) => {
    write(name, text);
    git("add", "-A");
    git("commit", "-qm", `${name} を変える`);
    return git("rev-parse", "HEAD");
  };
  git("init", "-qb", "main");
  git("config", "user.name", "test");
  git("config", "user.email", "test@example.com");
  commit("a", "1\n");
  commit("b", "1\n");
  /** origin/main を今の main に合わせる。取り寄せの代わり */
  const publish = () => git("update-ref", "refs/remotes/origin/main", "main");
  publish();
  const update = (branch, name, text) => {
    git("switch", "-qc", branch, "main");
    const sha = commit(name, text);
    git("switch", "-q", "main");
    return { title: branch, sha };
  };
  const heads = {
    a: update("bump-a", "a", "2\n"),
    b: update("bump-b", "b", "2\n"),
    a3: update("bump-a3", "a", "3\n"),
  };
  git("switch", "-qc", "work", "main");
  return { git, write, read, commit, publish, heads };
}

describe("ほかの所で作った差分を当てる", () => {
  it("2件を1つの変更として、コミットの候補に入れる", () => {
    const { git, read, heads } = setup();
    expect(whyNotTake(git)).toBeUndefined();
    squashHeads(git, [heads.a, heads.b]);
    expect([read("a"), read("b")]).toEqual(["2\n", "2\n"]);
    expect(git("diff", "--cached", "--name-only")).toBe("a\nb");
    expect(git("log", "--format=%h", "origin/main..HEAD")).toBe("");
  });

  it("枝を作った後に main が進んでいたら、進んだ先に当てる。main の新しい変更を消さない", () => {
    const { git, commit, publish, heads } = setup();
    git("switch", "-q", "main");
    commit("README", "後から入った1行\n");
    publish();
    git("switch", "-q", "work");
    expect(whyNotTake(git)).toBeUndefined();
    squashHeads(git, [heads.a]);
    expect(git("diff", "--cached", "--name-status", "origin/main")).toBe(
      "M\ta",
    );
  });

  it("当てた後に直してやり直した時は、当て直さず、直しを残す", () => {
    const { git, write, read, heads } = setup();
    whyNotTake(git);
    squashHeads(git, [heads.a]);
    write("b", "直し\n");
    git("add", "-A");
    expect(whyNotTake(git)).toContain("コミットしていない変更がある");
    expect([read("a"), read("b")]).toEqual(["2\n", "直し\n"]);
  });

  it("2件目が重なったら、1件目も残さず、始めた時の形に戻す", () => {
    const { git, read, heads } = setup();
    whyNotTake(git);
    expect(() => squashHeads(git, [heads.a, heads.a3])).toThrow("bump-a3");
    expect(git("status", "--porcelain")).toBe("");
    expect(git("log", "--format=%h", "origin/main..HEAD")).toBe("");
    expect(read("a")).toBe("1\n");
  });

  it("自分のコミットがある時は当てない", () => {
    const { git, commit } = setup();
    commit("c", "自分の変更\n");
    expect(whyNotTake(git)).toContain("もうコミットがある");
  });
});
