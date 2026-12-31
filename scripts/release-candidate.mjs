// リリース候補のブランチと、リリースPRを作る（リリース前の手順の RP-04）
// 使い方：node scripts/release-candidate.mjs <版を付けたPRのマージのコミット> <作ったセッションの識別子>
// 候補がもうある時（リリースを止める直しを main に入れた後）は、同じ使い方で候補とリリースPRの本文を新しいコミットへ進める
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

/** 候補の中身のうち、画面の写真に関わらないもの。文書だけなら撮り直さなくてよい */
const outsideScreens = (path) => path.startsWith("docs/") || /\.md$/.test(path);

/**
 * 紹介ページの写真が今の画面と合うと確かめたか。合わないまま候補を作ると、リリースPRの E2E が20分ほど後に落ち、確かめが全部やり直しになる（版 0.14.0、#735）
 * 「決まった作業」の写真は main でしか動かないので、PRごとでなく、候補を作る前に1回、機械で止める
 * base は最後に撮ったコミット（撮っていなければ undefined）、patch はその時の違い、changed は撮ったコミットと候補で違うファイル
 */
export function photoProblem({ base, patch, changed }) {
  const how =
    "main の先頭で「決まった作業」の「写真」を動かし（`gh api -X POST repos/goataka/kynt-ai/actions/workflows/routine.yml/dispatches -f ref=main -f 'inputs[task]=写真'`、2分ほど）、終わってから、もう一度候補を作ります";
  if (!base) return `紹介ページの写真を撮った記録がありません。${how}`;
  const after = changed.filter((path) => !outsideScreens(path));
  if (after.length > 0)
    return `紹介ページの写真を撮った ${base.slice(0, 7)} と、候補の中身が違います（${after.slice(0, 3).join("、")}${after.length > 3 ? ` ほか${after.length - 3}件` : ""}）。${how}`;
  if (patch.trim() !== "")
    return `紹介ページの写真が、${base.slice(0, 7)} の画面と違います。メモに「取り込む：写真」と書いたPRで差し替え、main に入れてから撮り直します。${how}`;
  return undefined;
}

/** 進めた候補の、リリースPRの本文。候補の行だけを直し、後から書いた所は残す */
export function advancedBody(body, { source, sha, count }) {
  const rows = [
    [
      /版を付けた main の `\w+` から/,
      `版を付けた main の \`${source.slice(0, 7)}\` から`,
    ],
    [/(公開するコミット\*\*：)`\w+`/, `$1\`${sha}\``],
    [/(前に公開した版からの変更\*\*：)PR \d+件/, `$1PR ${count}件`],
  ];
  return rows.reduce((text, [from, to]) => {
    if (!from.test(text))
      throw new Error(`リリースPRの本文に、直す行がありません：${from}`);
    return text.replace(from, to);
  }, body);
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

  const routine = succeeds("fetch", "-q", "origin", "routine")
    ? git("rev-parse", "FETCH_HEAD")
    : undefined;
  const base = routine && git("show", `${routine}:写真.base`);
  const photo = photoProblem({
    base,
    patch: routine ? git("show", `${routine}:写真.patch`) : "",
    changed: base
      ? git("diff", "--name-only", base, source).split("\n").filter(Boolean)
      : [],
  });
  if (photo) {
    console.error(photo);
    process.exit(1);
  }

  const current = git("ls-remote", "origin", `refs/heads/${branch}`).split(
    /\s/,
  )[0];
  if (current) git("fetch", "-q", "origin", branch);

  // 前の版で候補に足したコミットが release に別のコミットで残り、衝突することがある（版 0.10.0）
  const conflicted = !succeeds(
    "merge-tree",
    "--write-tree",
    "origin/release",
    source,
  );
  // 候補の中身は、main のコミットの木のまま変えない。衝突した release と、前の候補は、親に足すだけにする（push で前の候補を消さない）
  const parents = [
    ...(conflicted ? ["origin/release"] : []),
    ...(current && !succeeds("merge-base", "--is-ancestor", current, source)
      ? [current]
      : []),
  ];
  let sha = source;
  if (parents.length > 0) {
    sha = git(
      "commit-tree",
      `${source}^{tree}`,
      ...[source, ...parents].flatMap((parent) => ["-p", parent]),
      "-m",
      `chore: ${branch} に${conflicted ? " release" : "前の候補"}を取り込む（中身は変えない）${process.env.KYNT_COMMIT_TRAILER ? `\n\n${process.env.KYNT_COMMIT_TRAILER}` : ""}`,
    );
    if (git("diff", "--stat", source, sha) !== "")
      throw new Error("取り込みで中身が変わりました");
  }
  const before = git("rev-parse", "origin/release^2");
  const count = prNumbers(
    git("log", "--first-parent", "--format=%s", `${before}..${source}`),
  ).length;
  const bodyFile = join(tmpdir(), `release-${version}.md`);
  if (current) {
    if (sha === current) throw new Error(`候補はもう ${sha.slice(0, 7)} です`);
    const [pull] = JSON.parse(
      run("gh", [
        "api",
        `repos/${repo}/pulls?state=open&base=release&head=${repo.split("/")[0]}:${branch}`,
      ]),
    );
    if (!pull)
      throw new Error(`${branch} の、開いているリリースPRがありません`);
    // 公開の確かめを通した候補を、後から差し替えない
    if (pull.auto_merge || !pull.draft)
      throw new Error(
        `リリースPR #${pull.number} は、もう公開を待っています。下書きに戻してから進めます`,
      );
    writeFileSync(bodyFile, advancedBody(pull.body, { source, sha, count }));
    git("push", "-q", "origin", `${sha}:refs/heads/${branch}`);
    run("gh", [
      "api",
      "-X",
      "PATCH",
      `repos/${repo}/pulls/${pull.number}`,
      "-F",
      `body=@${bodyFile}`,
    ]);
    console.log(
      `リリースPR #${pull.number} の候補を ${current.slice(0, 7)} から ${sha.slice(0, 7)} へ進めました（PR ${count}件）。RP-05 からの確かめを、進めた候補でやり直します`,
    );
    return;
  }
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
