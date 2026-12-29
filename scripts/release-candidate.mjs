// リリース候補のブランチと、リリースPRを作る（リリース前の手順の RP-04）
// 使い方：node scripts/release-candidate.mjs <版を付けたPRのマージのコミット> <作ったセッションの識別子>
// 出どころ：オーナーの指示（2026-12-29 19:46）「決まった作業に関しては決定論的な処理にできる限り寄せるようにしてください。」
import { execFileSync, spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { execMaxBuffer } from "./exec-buffer.mjs";
import { editionOf } from "./release-published.mjs";
import { prNumbers } from "./release-prs.mjs";

/** リリース情報のページの、版の説明の文。タグの前後の空白をまとめる */
export function editionSummary(page, version) {
  const at = page.indexOf(`<div data-release="第${editionOf(version)}版">`);
  const text = /<dd>([\s\S]*?)<\/dd>/.exec(
    at === -1 ? "" : page.slice(at),
  )?.[1];
  if (!text)
    throw new Error("リリース情報のページに、この版の説明がありません");
  return text.replaceAll(/\s*\n\s*/g, "").trim();
}

/** リリースPRの本文。判断と報告の入口は判断書で、ここには候補の中身だけを書く */
export function candidateBody({
  version,
  previous,
  sha,
  source,
  release,
  count,
  summary,
  merged,
  session,
  url,
}) {
  const decision = `${url}/blob/main/docs/release-decision/${version}.md`;
  return [
    `> **まずこれを見てください：[版 ${version} のリリース判断書](${decision})**`,
    "",
    "公開は、公開の基準14項目と、作った役とは別のレビューの役の「公開の判定」で決めます。止める時は「Request changes」に理由を書いてください。「Update branch」は押さないでください。",
    "",
    "## Before",
    "",
    `公開中の画面は版 ${previous}（\`release\` の \`${release.slice(0, 7)}\`）です。`,
    "",
    "## After",
    "",
    `公開の画面が版 ${version} になります。${summary}`,
    "",
    "## How",
    "",
    `[リリース前の手順](../blob/main/docs/pre-release.md)の RP-04 です。版を付けた main の \`${source.slice(0, 7)}\` から \`rc/${version}\` を作りました（\`scripts/release-candidate.mjs\`）。${merged ? "`release` と衝突したので、`release` を取り込みました。中身は main のコミットと一字も違いません。" : ""}`,
    "",
    `- **公開するコミット**：\`${sha}\``,
    `- **前に公開した版からの変更**：PR ${count}件`,
    `- **テスト、準拠、セキュリティ、リスク、戻し方**：[判断書](${decision})`,
    "",
    "## 変更の種類",
    "",
    "- [x] リリース",
    "",
    "## 手順の記録",
    "",
    "- [x] S6 個人情報、機密情報、秘密を含めていない。試しのデータは架空だけ：gitleaks と `pnpm lint` の check-personal-info、secretlint で確かめる",
    `- [x] S11 リリース前の手順（docs/pre-release.md）を通し、実行の記録（docs/records/releases/版.md）を残した：[docs/records/releases/${version}.md](${url}/blob/main/docs/records/releases/${version}.md)`,
    "",
    `作ったセッション：${session}`,
    "",
    "🤖 Generated with [Claude Code](https://claude.com/claude-code)",
    "",
  ].join("\n");
}

function main() {
  const [given, session] = process.argv.slice(2);
  if (!given || !/^(session|cse)_\w+$/.test(session ?? "")) {
    console.error(
      "使い方：node scripts/release-candidate.mjs <main のコミット> <作ったセッションの識別子>",
    );
    process.exit(2);
  }
  const repo = process.env.GITHUB_REPOSITORY ?? "goataka/kynt-ai";
  const run = (command, args) =>
    execFileSync(command, args, {
      encoding: "utf8",
      maxBuffer: execMaxBuffer,
    }).trim();
  const git = (...args) => run("git", args);
  const succeeds = (...args) => spawnSync("git", args).status === 0;
  git("fetch", "-q", "origin", "main", "release");
  const source = git("rev-parse", given);
  if (!succeeds("merge-base", "--is-ancestor", source, "origin/main"))
    throw new Error(`${given} は main にありません`);
  const show = (path, commit = source) => git("show", `${commit}:${path}`);
  const { version } = JSON.parse(show("package.json"));
  const { version: previous } = JSON.parse(
    show("package.json", "origin/release"),
  );
  if (version === previous) throw new Error(`版が前と同じ ${version} です`);
  const branch = `rc/${version}`;
  if (git("ls-remote", "origin", `refs/heads/${branch}`))
    throw new Error(`${branch} がもうあります`);

  // 前の版で候補に足したコミットが release に別のコミットで残り、衝突することがある（版 0.10.0）
  let sha = source;
  const conflicted = !succeeds(
    "merge-tree",
    "--write-tree",
    "origin/release",
    source,
  );
  if (conflicted) {
    // 候補の中身は、main のコミットの木のまま変えず、release を親に足すだけにする
    sha = git(
      "commit-tree",
      `${source}^{tree}`,
      "-p",
      source,
      "-p",
      "origin/release",
      "-m",
      `chore: ${branch} に release を取り込む（中身は変えない）${process.env.KYNT_COMMIT_TRAILER ? `\n\n${process.env.KYNT_COMMIT_TRAILER}` : ""}`,
    );
    if (git("diff", "--stat", source, sha) !== "")
      throw new Error("取り込みで中身が変わりました");
  }
  const before = git("rev-parse", "origin/release^2");
  const count = prNumbers(
    git("log", "--first-parent", "--format=%s", `${before}..${source}`),
  ).length;
  const bodyFile = join(tmpdir(), `release-${version}.md`);
  writeFileSync(
    bodyFile,
    candidateBody({
      version,
      previous,
      sha,
      source,
      release: git("rev-parse", "origin/release"),
      count,
      merged: conflicted,
      session,
      url: `https://github.com/${repo}`,
      summary: editionSummary(
        show("public/about/releases/index.html"),
        version,
      ),
    }),
  );
  git("push", "-q", "origin", `${sha}:refs/heads/${branch}`);
  const number = run("gh", [
    "api",
    "-X",
    "POST",
    `repos/${repo}/pulls`,
    "-f",
    `title=chore: 実証版 第${editionOf(version)}版（${version}）を公開する`,
    "-f",
    `head=${branch}`,
    "-f",
    "base=release",
    "-F",
    "draft=true",
    "-F",
    `body=@${bodyFile}`,
    "--jq",
    ".number",
  ]);
  console.log(
    `リリースPR #${number} を下書きで出しました（${branch}、${sha.slice(0, 7)}、PR ${count}件${conflicted ? "、release を取り込んだ" : ""}）`,
  );
  if (conflicted)
    console.log(
      "衝突の元になった release だけのコミットが、どれも main にあることを確かめます：\n" +
        git(
          "log",
          "--format=%h %s",
          "--no-merges",
          "origin/release",
          "--not",
          source,
        ),
    );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
