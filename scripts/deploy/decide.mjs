// 公開する版を決める。.github/workflows/deploy.yml の decide から呼ぶ
// 公開先は2つ。利用者向けの公開版（/）と、リリース前の内容を確かめる確認用の場所（/preview/）
// - release ブランチが無い間：main への push で、/ も /preview/ も main の版にする
// - release ブランチがある時：公開はいつも release の上の deploy.yml で動かす。main の deploy.yml は公開しない
//   - release への push：/ は release の先頭。/preview/ は今公開している確認用の版のまま
//   - 切り戻し（sha）：/ は release の first-parent の履歴にある前の版。/preview/ は今のまま
//   - 確認用の更新（preview_sha）：main で check が通った時に ci.yml が動かす。/preview/ は main の版、/ は今公開している版のまま
// 手順と理由は docs/manual/release-procedure.md の「公開の仕組み」と「確認用の場所」
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const shaPattern = /^[0-9a-f]{40}$/;

/** 公開しないで止める理由 */
export class DecideError extends Error {}

/** @param {unknown} value */
export function isSha(value) {
  return typeof value === "string" && shaPattern.test(value);
}

/**
 * @typedef {{
 *   refType: string,
 *   refName: string,
 *   headSha: string,
 *   rollbackSha: string,
 *   previewSha: string,
 * }} DecideInput
 * @typedef {{
 *   releaseExists: () => Promise<boolean>,
 *   firstParent: (ref: string) => Promise<string[]>,
 *   readServed: (path: string) => Promise<string | undefined>,
 *   recordedSite: () => Promise<string | undefined>,
 *   recordedPreview: () => Promise<string | undefined>,
 *   sleep: (ms: number) => Promise<void>,
 *   notice: (message: string) => void,
 * }} DecideDeps
 * @typedef {{
 *   deploy: boolean,
 *   siteSha: string,
 *   previewSha: string,
 *   previewFallbackSha: string,
 * }} Decision
 */

/** 今の / の版を読む時に、前の公開がまだ配られていない間に待つ回数と間 */
export const servedRetries = 20;
export const servedRetryMs = 15_000;

/**
 * どの版を / と /preview/ に出すかを決める
 * @param {DecideInput} input
 * @param {DecideDeps} deps
 * @returns {Promise<Decision>}
 */
export async function decide(input, deps) {
  const { refType, refName, headSha, rollbackSha, previewSha } = input;
  if (refType !== "branch") {
    throw new DecideError("公開はブランチの上でだけ動かす");
  }
  if (rollbackSha !== "" && previewSha !== "") {
    throw new DecideError(
      "切り戻し（sha）と確認用の更新（preview_sha）は一緒に動かさない",
    );
  }
  if (refName === "main") {
    if (rollbackSha !== "") {
      throw new DecideError("切り戻しは release の上で動かす");
    }
    if (previewSha !== "") {
      throw new DecideError(
        "確認用の更新は release の上で動かす（main の check が通ると ci.yml が動かす）",
      );
    }
    if (await deps.releaseExists()) {
      deps.notice(
        "release ブランチがあるため、main からは公開しない。/ はリリースPRで、/preview/ は main の check が通った時に release の上の Deploy で出す",
      );
      return {
        deploy: false,
        siteSha: "",
        previewSha: "",
        previewFallbackSha: "",
      };
    }
    const mainHistory = await deps.firstParent("HEAD");
    const fallback = await servedPreview(deps, mainHistory);
    return {
      deploy: true,
      siteSha: headSha,
      previewSha: headSha,
      previewFallbackSha: fallback === headSha ? "" : (fallback ?? ""),
    };
  }
  if (refName !== "release") {
    throw new DecideError(
      "公開は release か、release が無い間の main からだけ",
    );
  }
  const releaseHistory = await deps.firstParent("HEAD");
  const mainHistory = await deps.firstParent("origin/main");
  if (previewSha !== "") {
    if (!isSha(previewSha)) {
      throw new DecideError(
        "確認用の版は、40文字のコミットのSHA（小文字）で入れる",
      );
    }
    if (!mainHistory.includes(previewSha)) {
      throw new DecideError(
        `${previewSha} は main の first-parent の履歴に無い。確認用には main の版だけを出す`,
      );
    }
    const site = await currentSite(deps, releaseHistory);
    deps.notice(
      `確認用の更新：/preview/ を ${previewSha} にする。/ は今公開している ${site} のまま`,
    );
    const fallback = await servedPreview(deps, mainHistory);
    return {
      deploy: true,
      siteSha: site,
      previewSha,
      previewFallbackSha: fallback === previewSha ? "" : (fallback ?? ""),
    };
  }
  let siteSha = headSha;
  if (rollbackSha !== "") {
    if (!isSha(rollbackSha)) {
      throw new DecideError(
        "切り戻しの版は、40文字のコミットのSHA（小文字）で入れる",
      );
    }
    // release の first-parent の履歴は、リリースPRのマージで公開してきた版の並び。それ以外の版は出さない
    if (!releaseHistory.includes(rollbackSha)) {
      throw new DecideError(
        `${rollbackSha} は release の first-parent の履歴に無い。前に公開した版ではないため公開しない。新しい内容はリリースPRで出す`,
      );
    }
    deps.notice(`切り戻し：前に公開した版 ${rollbackSha} を公開し直す`);
    siteSha = rollbackSha;
  }
  const preview = await servedPreview(deps, mainHistory);
  return {
    deploy: true,
    siteSha,
    previewSha: preview ?? "",
    previewFallbackSha: "",
  };
}

/**
 * 今公開している確認用の版。読めない時と main の版でない時は undefined（確認用は作れなかったページにする）
 * @param {DecideDeps} deps
 * @param {string[]} mainHistory
 */
async function servedPreview(deps, mainHistory) {
  // 配られている preview/version.txt は、前の公開の後もしばらく古い版を返すことがある（2026-12-16 の版 0.1.0 の公開で、
  // /preview/ が古い版に戻った）。前の公開の記録を先に使い、記録が無い時だけ配られている版を読む
  const recorded = await deps.recordedPreview();
  if (isSha(recorded) && mainHistory.includes(recorded)) return recorded;
  const served = await deps.readServed("preview/version.txt");
  if (isSha(served) && mainHistory.includes(served)) return served;
  deps.notice(
    "今公開している確認用の版が読めないか、main の版でない。作り直しに使わない",
  );
  return undefined;
}

/**
 * 今公開している / の版。確認用だけを更新する時に、/ を変えないために使う
 * 読めない時と release の版でない時は、公開しないで止める
 * 公開の直後は前の版が配られていることがあるので、前の公開の記録と合うまで待つ
 * @param {DecideDeps} deps
 * @param {string[]} releaseHistory
 */
async function currentSite(deps, releaseHistory) {
  const recorded = await deps.recordedSite();
  // 記録が無い時は、配られている版が新しいかを確かめようがないので、読めない時だけ少し待つ
  const attempts = isSha(recorded) ? servedRetries : 3;
  let served;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    served = await deps.readServed("version.txt");
    const settled = isSha(served) && (!isSha(recorded) || served === recorded);
    if (settled) break;
    if (attempt < attempts) await deps.sleep(servedRetryMs);
  }
  if (!isSha(served)) {
    throw new DecideError(
      "今公開している / の版（version.txt）が読めない。/ を変えないため、公開しない",
    );
  }
  if (isSha(recorded) && served !== recorded) {
    throw new DecideError(
      `配られている / の版 ${served} が、前の公開の記録 ${recorded} と合わない。/ を変えないため、公開しない`,
    );
  }
  if (!releaseHistory.includes(served)) {
    throw new DecideError(
      `今公開している / の版 ${served} が release の first-parent の履歴に無い。/ を変えないため、公開しない`,
    );
  }
  return served;
}

// ここから下は GitHub Actions の上で動かす部分

/** @param {string[]} args */
function git(args) {
  return execFileSync("git", args, { encoding: "utf8" });
}

/** @param {string} siteUrl */
function readServedFrom(siteUrl) {
  /** @param {string} path */
  return async (path) => {
    try {
      const response = await fetch(`${siteUrl}${path}?t=${Date.now()}`, {
        cache: "no-store",
      });
      if (!response.ok) return undefined;
      return (await response.text()).trim();
    } catch {
      return undefined;
    }
  };
}

/**
 * いちばん新しい、公開した Deploy の動きが残した / の版（site）と /preview/ の版（preview）。読めない時は undefined
 * 記録は1回だけ落として、両方の読み出しで使う
 * @param {string} repo
 */
function recordedOf(repo) {
  /** @type {Promise<string | undefined> | undefined} */
  let loaded;
  const load = () => (loaded ??= downloadRecord(repo));
  /** @param {string} name */
  const read = async (name) => {
    const dir = await load();
    if (dir === undefined) return undefined;
    try {
      return readFileSync(join(dir, name), "utf8").trim();
    } catch {
      return undefined;
    }
  };
  return {
    site: () => read("deployed-version.txt"),
    preview: () => read("preview-version.txt"),
  };
}

/**
 * いちばん新しい、公開した Deploy の動きが残した記録（deployed-version）を落とした場所。読めない時は undefined
 * @param {string} repo
 * @returns {Promise<string | undefined>}
 */
function downloadRecord(repo) {
  return (async () => {
    try {
      const ids = execFileSync(
        "gh",
        [
          "api",
          `repos/${repo}/actions/workflows/deploy.yml/runs?status=success&per_page=20`,
          "--jq",
          ".workflow_runs[].id",
        ],
        { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
      )
        .split("\n")
        .filter((id) => /^\d+$/.test(id));
      for (const id of ids) {
        const count = execFileSync(
          "gh",
          [
            "api",
            `repos/${repo}/actions/runs/${id}/artifacts`,
            "--jq",
            '[.artifacts[] | select(.name == "deployed-version" and .expired == false)] | length',
          ],
          { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
        ).trim();
        if (count === "0") continue;
        const dir = mkdtempSync(join(tmpdir(), "deployed-"));
        execFileSync(
          "gh",
          [
            "run",
            "download",
            id,
            "-R",
            repo,
            "-n",
            "deployed-version",
            "-D",
            dir,
          ],
          { stdio: ["ignore", "pipe", "pipe"] },
        );
        return dir;
      }
    } catch {
      // 記録が読めない時は、配られている版だけで決める
    }
    return undefined;
  })();
}

async function main() {
  const env = process.env;
  const recorded = recordedOf(env.REPO ?? "");
  /** @type {DecideDeps} */
  const deps = {
    releaseExists: async () => {
      // 0 は release がある、2 は無い。それ以外は確かめられなかったので、公開しないで止める
      try {
        git(["ls-remote", "--exit-code", "origin", "refs/heads/release"]);
        return true;
      } catch (error) {
        const status = /** @type {{ status?: number }} */ (error).status;
        if (status === 2) return false;
        throw new DecideError(
          `release ブランチがあるかを確かめられなかった（git ls-remote の終わりの値 ${status}）`,
        );
      }
    },
    firstParent: async (ref) =>
      git(["rev-list", "--first-parent", ref])
        .split("\n")
        .filter((line) => line !== ""),
    readServed: readServedFrom(env.SITE_URL ?? ""),
    recordedSite: recorded.site,
    recordedPreview: recorded.preview,
    sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
    notice: (message) => console.log(`::notice::${message}`),
  };
  try {
    const decision = await decide(
      {
        refType: env.REF_TYPE ?? "",
        refName: env.REF_NAME ?? "",
        headSha: env.HEAD_SHA ?? "",
        rollbackSha: env.ROLLBACK_SHA ?? "",
        previewSha: env.PREVIEW_SHA ?? "",
      },
      deps,
    );
    const lines = [
      `deploy=${decision.deploy}`,
      `site_sha=${decision.siteSha}`,
      `preview_sha=${decision.previewSha}`,
      `preview_fallback_sha=${decision.previewFallbackSha}`,
    ];
    console.log(lines.join("\n"));
    if (env.GITHUB_OUTPUT) {
      appendFileSync(env.GITHUB_OUTPUT, `${lines.join("\n")}\n`);
    }
    return 0;
  } catch (error) {
    if (error instanceof DecideError) {
      console.log(`::error::${error.message}`);
      return 1;
    }
    throw error;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = await main();
}
