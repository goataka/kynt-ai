// ほかの所で作った差分（Dependabot のPR、「決まった作業」）を、今のブランチに当てる時の git の動き。scripts/pr.mjs が使う
import { execFileSync } from "node:child_process";
import { execMaxBuffer } from "./exec-buffer.mjs";

/** cwd で git を動かす。落ちた時は、git の出した文を付けて投げる */
export const gitIn =
  (cwd) =>
  (...args) => {
    try {
      return execFileSync("git", args, {
        cwd,
        encoding: "utf8",
        maxBuffer: execMaxBuffer,
        stdio: ["ignore", "pipe", "pipe"],
      }).trim();
    } catch (error) {
      throw new Error(`${error.stdout}\n${error.stderr}`.trim());
    }
  };

/**
 * 差分を当ててよいか。よければ、先頭を今の origin/main に合わせる
 * もうコミットか、コミットしていない変更がある時は、わけを返す。前に当てたものや、当てた後の直しを消さないため
 */
export function whyNotTake(git) {
  if (git("log", "--format=%h", "origin/main..HEAD") !== "")
    return "もうコミットがあるので";
  if (git("status", "--porcelain") !== "")
    return "コミットしていない変更があるので（前に当てたものなら、このまま進める）";
  // 枝を作った後に main が進んでいると、古い先頭に当てることになる
  git("merge", "-q", "--ff-only", "origin/main");
  return undefined;
}

/** heads（{ title, sha }）の差分を順に当て、コミットの候補にする。1つでも重なれば、全部を始めた時の形に戻して投げる */
export function squashHeads(git, heads) {
  const start = git("rev-parse", "HEAD");
  for (const { title, sha } of heads) {
    try {
      git("merge", "-q", "--squash", sha);
      // 続けて当てられるように、いったんコミットする。最後に1つにまとめる
      git("commit", "-q", "--no-verify", "-m", title);
    } catch (error) {
      git("reset", "-q", "--hard", start);
      throw new Error(`${title} を当てられません：\n${error.message}`, {
        cause: error,
      });
    }
  }
  git("reset", "-q", "--soft", start);
}
