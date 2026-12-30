// 公開の後の確かめの結果と、公開した日を、決まった場所に書き入れる（リリース前の手順の RP-14 から RP-17）
// 使い方：node scripts/release-published.mjs 0.10.0（GitHub の記録を読み、手元のファイルを直す）
// AIが書くのは、振り返りの「（書く）」だけ。公開の後の確かめが通っていなければ、何も書かずに止まる
// 出どころ：オーナーの指示（2026-12-29 19:46）「リリースノートの作成など決まった作業に関しては決定論的な処理にできる限り寄せるようにしてください。」
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { addHistoryEntries } from "./changes.mjs";
import {
  isTrustedReview,
  parseReview,
} from "kynt-ai-team/scripts/check-pr-record.mjs";
import { execMaxBuffer } from "./exec-buffer.mjs";
import { ownerStand, verdictRecord } from "./release-criteria.mjs";
import { prNumbers } from "./release-prs.mjs";
import { reworkOf } from "./rework-ranking.mjs";
import { jobLog } from "./job-log.mjs";

/** 振り返りの観点リストの場所。package.json に固定した kynt-ai-team の版 */
export const retrospectivePath =
  "node_modules/kynt-ai-team/docs/release-retrospective.md";

/** GitHub の時刻（UTC）を、日本の「年-月-日 時:分」にする */
export const japanTime = (iso) =>
  new Date(Date.parse(iso) + 9 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 16)
    .replace("T", " ");

/** 版の番号から「第10版」の数を取り出す */
export const editionOf = (version) => Number(version.split(".")[1]);

/** 1回だけ現れる文を替える。見つからない時は、書き入れたつもりで抜けないように止める */
export function replaceOnce(text, from, to, where) {
  const at = text.indexOf(from);
  if (at === -1) throw new Error(`${where} に「${from}」がありません`);
  return text.slice(0, at) + to + text.slice(at + from.length);
}

/** リリースノートの、この版の状態を公開済みにする */
export function notesPublished(notes, { version, date, pr }) {
  const heading = `## 実証版 第${editionOf(version)}版\n`;
  const at = notes.indexOf(heading);
  if (at === -1)
    throw new Error(`リリースノートに「${heading.trim()}」がありません`);
  const next = notes.indexOf("\n## ", at + heading.length);
  const end = next === -1 ? notes.length : next;
  const section = replaceOnce(
    notes.slice(at, end),
    "- **状態**：公開の判断待ち",
    `- **状態**：公開済み（${date}、リリースPR #${pr}）`,
    `リリースノートの第${editionOf(version)}版`,
  );
  return notes.slice(0, at) + section + notes.slice(end);
}

/** リリース情報のページの、この版の日付と、更新の履歴の公開の知らせ */
export function pagePublished(page, { version, date }) {
  const edition = `第${editionOf(version)}版`;
  const [year, month, day] = date.split("-").map(Number);
  return addHistoryEntries(
    replaceOnce(
      page,
      `<dt>${edition}<span class="small">（公開の判断待ち）</span></dt>`,
      `<dt>${edition}<span class="small">（${year}年${month}月${day}日）</span></dt>`,
      "リリース情報のページ",
    ),
    [
      {
        date,
        text: `実証版 ${edition}（${version}）を公開しました。「使ってみる」から、このページの機能を試せます。`,
      },
    ],
  );
}

/** 実行の記録の、手順の行を書く。もう済みの行は変えない。行が無い時は、書いたつもりで抜けないように止める */
export function recordDone(
  record,
  id,
  { at, role, result, evidence, state = "済み" },
) {
  const line = new RegExp(`^\\| ${id} \\| ([^|]+) \\| ([^|]+) \\|.*$`, "m");
  const found = line.exec(record);
  if (!found) throw new Error(`実行の記録に ${id} の行がありません`);
  if (!["まだ", "途中"].includes(found[2].trim())) return record;
  return record.replace(
    line,
    () =>
      `| ${id} | ${found[1].trim()} | ${state} | ${at} | ${role} | ${result} | ${evidence} |`,
  );
}

/** 判断書の「6. 公開の後の結果」の行。「まだ」か空の行だけを替える。行が無い時は止める */
export function decisionResult(decision, item, result, evidence) {
  const start = decision.indexOf("\n## 6. ");
  if (start === -1)
    throw new Error("判断書に「6. 公開の後の結果」がありません");
  const head = decision.slice(0, start);
  const section = decision.slice(start);
  const line = new RegExp(`^\\| ${item} \\| *([^|]*)\\|.*$`, "m");
  const found = line.exec(section);
  if (!found) throw new Error(`判断書の6に「${item}」の行がありません`);
  if (!["", "まだ"].includes(found[1].trim())) return decision;
  return (
    head + section.replace(line, () => `| ${item} | ${result} | ${evidence} |`)
  );
}

/**
 * 公開を決めたもの。オーナーの Approve か、先頭を見た「公開してよい」の判定の記録。
 * どちらも無ければ undefined（起きていない判定を書かない）
 */
export function decidedBy({ reviews, owner, headSha, pr }) {
  if (ownerStand(reviews, { owner, headSha }) === "approved") {
    const approval = reviews.findLast(
      (r) => r.user.login === owner && r.state === "APPROVED",
    );
    return {
      approved: true,
      text: `オーナーが #${pr} を Approve した（${japanTime(approval.submitted_at)}）`,
    };
  }
  const verdict = verdictRecord(reviews, headSha);
  if (!verdict || verdict.problem || !/^公開してよい/.test(verdict.result))
    return undefined;
  return {
    approved: false,
    text: `レビューの役（${verdict.session}）が #${pr} の先頭に「公開の判定：${verdict.result}」を記録した`,
  };
}

/** E2E のログの、落ちた件数 */
export const failedCount = (logs) =>
  logs.reduce(
    (sum, log) =>
      sum + Number([...log.matchAll(/^.*?(\d+) failed/gm)].at(-1)?.[1] ?? 0),
    0,
  );

/** E2E のログから、通った件数を足す。1台でも読めなければ undefined */
export function passedCount(logs) {
  const counts = logs.map((log) =>
    Number([...log.matchAll(/(\d+) passed/g)].at(-1)?.[1] ?? NaN),
  );
  const total = counts.reduce((a, b) => a + b, 0);
  return counts.length > 0 && Number.isFinite(total) ? total : undefined;
}

/** 前の振り返りのタスクのうち、済んだと書いていないもの */
export function openTasks(retrospective) {
  return retrospective
    .split("\n")
    .filter((line) => /^\| RT-\d+ \|/.test(line))
    .filter((line) => !/済み/.test(line.split("|").at(-2)))
    .map((line) =>
      line
        .split("|")
        .slice(1, 3)
        .map((s) => s.trim()),
    );
}

/** 振り返りの下書き。機械で分かる数字は書き、読んで決めることは「（書く）」を残す */
export function retrospectiveDraft({
  version,
  previous,
  date,
  viewpoints,
  facts,
  tasks,
}) {
  return [
    `# 版 ${version} の振り返り`,
    "",
    `- **日時**：${date}（日本時間）`,
    "- **まとめた役**：計画（AI）。数字は `scripts/release-published.mjs` が記録から数えた",
    `- **材料**：[版 ${version} の実行の記録](../releases/${version}.md)、[リリース判断書](../../release-decision/${version}.md)、[作業記録](../work-log.md)、[使用量の記録](../usage-log.md)、[不具合の記録](../defects/README.md)`,
    "- **出どころ**：[リリース前の手順](../../pre-release.md)の RP-17。オーナーの指示（2026-12-23 12:21）による手順",
    "",
    "## 観点リストの見直し",
    "",
    "（書く）",
    "",
    "## 観点ごとの確かめ",
    "",
    "| 観点 | 起きたこと | 良かったこと | 直すこと |",
    "| --- | --- | --- | --- |",
    ...viewpoints.map(
      ([id, name]) =>
        `| ${id} ${name} | ${facts[id] ? `${facts[id]}。` : ""}（書く） | （書く） | （書く） |`,
    ),
    "",
    "## タスク",
    "",
    `前の版（${previous}）から残っているタスク：${tasks.length === 0 ? "無い" : tasks.map(([id, text]) => `${id}（${text}）`).join("、")}`,
    "",
    "| ID | 中身 | 受け持ち | 行き先 | 状態 |",
    "| --- | --- | --- | --- | --- |",
    "| （書く） | | | | |",
    "",
  ].join("\n");
}

/** 振り返りの観点リスト。[番号, 名前] */
export const viewpointsOf = (text) =>
  [...text.matchAll(/^\| (RV-\d+) \| ([^|]+) \|/gm)].map(([, id, name]) => [
    id,
    name.trim(),
  ]);

function main() {
  const version = process.argv[2];
  if (!/^\d+\.\d+\.\d+$/.test(version ?? "")) {
    console.error(
      "使い方：node scripts/release-published.mjs 版（0.10.0 の形）",
    );
    process.exit(2);
  }
  const repo = process.env.GITHUB_REPOSITORY ?? "goataka/kynt-ai";
  const run = (command, args) =>
    execFileSync(command, args, {
      encoding: "utf8",
      maxBuffer: execMaxBuffer,
      stdio: "pipe",
    });
  const gh = (path) => JSON.parse(run("gh", ["api", path]));
  // 公開のマージコミットは release にだけある。手元に無いと、入ったPRを数える所で途中まで書いて止まる
  run("git", ["fetch", "-q", "origin", "release"]);
  const stop = (message) => {
    console.error(message);
    process.exit(1);
  };
  const url = `https://github.com/${repo}`;
  const owner = repo.split("/")[0];

  const pull = gh(
    `repos/${repo}/pulls?state=closed&base=release&head=${owner}:rc/${version}`,
  ).find((p) => p.merged_at);
  if (!pull) stop(`rc/${version} のリリースPRは、まだマージされていません`);
  const pr = pull.number;
  const sha = pull.merge_commit_sha;
  const reviews = gh(`repos/${repo}/pulls/${pr}/reviews?per_page=100`);
  const runs = (query) =>
    gh(`repos/${repo}/actions/runs?per_page=100&${query}`).workflow_runs;
  const deploy = runs(`head_sha=${sha}&event=push`).find(
    (r) =>
      r.path === ".github/workflows/deploy.yml" && r.conclusion === "success",
  );
  if (!deploy) stop(`${sha.slice(0, 7)} の Deploy の成功がありません`);
  // リリースPRのマージの後に動いた公開の画面の E2E。落ちた実行も、理由を書く所と一緒に残す
  let e2e;
  const failures = [];
  const later = [];
  const checks = ["workflow_run", "workflow_dispatch"]
    .flatMap(
      (event) =>
        gh(
          `repos/${repo}/actions/workflows/e2e.yml/runs?event=${event}&created=${encodeURIComponent(`>=${pull.merged_at}`)}&per_page=100`,
        ).workflow_runs,
    )
    .filter((r) => ["success", "failure"].includes(r.conclusion))
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
  for (const candidate of checks) {
    // 公開した版の確かめが通った後の実行は、確認用の場所の更新の確かめ。落ちていれば、公開した版のことかを人が見られるように出す
    if (e2e && Date.parse(candidate.created_at) > Date.parse(e2e.updated_at)) {
      if (candidate.conclusion === "failure") later.push(candidate.html_url);
      continue;
    }
    const jobs = gh(
      `repos/${repo}/actions/runs/${candidate.id}/jobs?per_page=100`,
    ).jobs.filter(
      (j) =>
        /^e2e-part/.test(j.name) &&
        ["success", "failure"].includes(j.conclusion),
    );
    const logs = jobs.map((j) => jobLog(run, repo, j.id));
    if (logs.length === 0) continue;
    if (candidate.conclusion === "failure")
      failures.push({ ...candidate, failed: failedCount(logs) });
    // 成功は、Deploy が終わった後に始まり、公開した版を見た実行だけを使う
    else if (
      !e2e &&
      Date.parse(candidate.created_at) >= Date.parse(deploy.updated_at) &&
      logs.every((log) => log.includes(`公開中の版：${sha}`))
    )
      e2e = { ...candidate, passed: passedCount(logs) };
  }
  if (!e2e?.passed)
    stop(
      `公開中の版 ${sha.slice(0, 7)} を確かめた E2E の成功が、まだありません`,
    );

  const merged = japanTime(pull.merged_at);
  const date = merged.slice(0, 10);
  const decision = decidedBy({ reviews, owner, headSha: pull.head.sha, pr });
  if (!decision)
    stop(
      `#${pr} の先頭に、オーナーの Approve も「公開してよい」の判定の記録も見つかりません。何が公開を決めたかを先に確かめます`,
    );
  const { approved, text: decided } = decision;
  const edit = (path, change) =>
    writeFileSync(path, change(readFileSync(path, "utf8")));
  const published = `Deploy（公開版の更新）が成功し、${japanTime(deploy.updated_at)} に公開した。公開の後の E2E が、公開中の版が \`${sha.slice(0, 7)}\` になったのを確かめ、${e2e.passed}件すべて通った（${japanTime(e2e.updated_at)}）${failures.map((f) => `。落ちた実行：[${japanTime(f.created_at)} に始まった E2E](${url}/actions/runs/${f.id})で ${f.failed}件。理由：（書く）`).join("")}`;
  const evidence = `[Deploy](${url}/actions/runs/${deploy.id})、[E2E](${url}/actions/runs/${e2e.id})`;

  edit("docs/release-notes.md", (t) =>
    notesPublished(t, { version, date, pr }),
  );
  edit("public/about/releases/index.html", (t) =>
    pagePublished(t, { version, date }),
  );
  const now = japanTime(new Date().toISOString());
  const review = reviews.findLast(
    (r) => isTrustedReview(r) && parseReview(r.body)?.result === "問題なし",
  );
  edit(`docs/records/releases/${version}.md`, (t) =>
    [
      [
        "RP-13",
        {
          at: japanTime(review?.submitted_at ?? pull.merged_at),
          role: "レビュー",
          result: `レビューの役が #${pr} の \`${pull.head.sha.slice(0, 7)}\` を「問題なし」とした`,
          evidence: `[レビュー ${review?.id}](${review?.html_url})`,
        },
      ],
      [
        "RP-14",
        {
          at: merged,
          role: approved ? "経営者（オーナー）" : "レビュー、リリース管理",
          result: `${decided}。自動マージでマージコミット \`${sha.slice(0, 7)}\` が \`release\` に入った（${merged}）`,
          evidence: `[#${pr}](${url}/pull/${pr})`,
        },
      ],
      [
        "RP-15",
        {
          at: japanTime(e2e.updated_at),
          role: "リリース管理、運用",
          result: published,
          evidence,
        },
      ],
      [
        "RP-16",
        {
          at: now,
          role: "リリース管理",
          result:
            "リリースノートを公開済みにし、リリース情報のページの日付を公開した日にし、更新の履歴と判断書の「公開の後の結果」を書いた（`scripts/release-published.mjs`）",
          evidence: `[リリース判断書](../../release-decision/${version}.md#6-公開の後の結果)`,
        },
      ],
      [
        "RP-17",
        {
          // 振り返りを書き終えた時に、時刻と結果を書く
          at: "（書く）",
          role: "計画",
          result: "観点リストの全部の観点を確かめ、タスクを（書く）件出した",
          evidence: `[振り返り](../retrospectives/${version}.md)`,
        },
      ],
    ].reduce((text, [id, row]) => recordDone(text, id, row), t),
  );
  const results = [
    ["公開の仕組み", `${decided}。${published}`, evidence],
    [
      "振り返り",
      "観点リストの全部の観点を確かめ、タスクを（書く）件出した",
      `[版 ${version} の振り返り](../records/retrospectives/${version}.md)`,
    ],
    // 判定で公開した版では、マネージャーが照らし合わせて書く
    ...(approved
      ? [
          [
            "公開の判定の照らし合わせ",
            "対象外",
            "オーナーの Approve で公開した版",
          ],
        ]
      : []),
  ];
  edit(`docs/release-decision/${version}.md`, (t) =>
    results.reduce((text, row) => decisionResult(text, ...row), t),
  );

  const target = `docs/records/retrospectives/${version}.md`;
  const readme = "docs/records/retrospectives/README.md";
  const previous = [
    ...readFileSync(readme, "utf8").matchAll(/^ {2}- \[([\d.]+)\]/gm),
  ]
    .map((m) => m[1])
    .filter((v) => v !== version)
    .at(-1);
  if (!existsSync(target)) {
    const before = run("git", ["rev-parse", `${sha}^1^2`]).trim();
    const numbers = prNumbers(
      run("git", [
        "log",
        "--first-parent",
        "--format=%s",
        `${before}..${pull.head.sha}`,
      ]),
    );
    const rework = numbers.map((n) =>
      reworkOf(
        gh(`repos/${repo}/pulls/${n}/reviews?per_page=100`).filter(
          isTrustedReview,
        ),
      ),
    );
    const defects = run("git", [
      "diff",
      "--diff-filter=A",
      "--name-only",
      `${before}..${pull.head.sha}`,
      "--",
      "docs/records/defects",
    ])
      .split("\n")
      .flatMap((f) => /(D-\d+)\.md$/.exec(f)?.[1] ?? []);
    const old = readFileSync(
      `docs/records/retrospectives/${previous}.md`,
      "utf8",
    );
    const tasks = openTasks(old);
    writeFileSync(
      target,
      retrospectiveDraft({
        version,
        previous,
        date: now.slice(0, 10),
        viewpoints: viewpointsOf(readFileSync(retrospectivePath, "utf8")),
        tasks,
        facts: {
          "RV-01": `PR ${numbers.length}件が入った`,
          "RV-02": `公開の後の E2E は ${e2e.passed}件すべて通った。この版で記録した不具合は${defects.length}件${defects.length > 0 ? `（${defects.join("、")}）` : ""}`,
          "RV-03": `${numbers.length}件のうち、差し戻しがあったPRは${rework.filter((r) => r.returned > 0).length}件`,
          "RV-04": `リリースPRを出してからマージまで ${japanTime(pull.created_at)} から ${merged}`,
          "RV-13": `前の版（${previous}）で、済みと書いていないタスクは${tasks.length}件${tasks.length > 0 ? `（${tasks.map(([id]) => id).join("、")}）` : ""}`,
        },
      }),
    );
    edit(readme, (t) =>
      replaceOnce(
        t,
        `  - [${previous}](${previous}.md)\n`,
        `  - [${previous}](${previous}.md)\n  - [${version}](${version}.md)\n`,
        readme,
      ),
    );
  }
  run("npx", [
    "--no",
    "--",
    "prettier",
    "--write",
    "public/about/releases/index.html",
    target,
  ]);
  console.log(
    [
      `版 ${version} を ${merged} に公開。E2E ${e2e.passed}件。残りは ${target} の「（書く）」`,
      // リリース情報のページを変えるので、着手の知らせが要る。最初のコミットより前に知らせる
      `コミットの前に着手を知らせる：pnpm run pr:start "版 ${version} の公開の記録と振り返り" "オーナーと監査の人が、公開が済んだかと結果を文書で見られない" "公開と、公開の後の確かめが済んだため"`,
      ...(later.length > 0
        ? [
            "公開の確かめが通った後に落ちた E2E があります。公開した版のことなら、記録に足します：",
            ...later,
          ]
        : []),
    ].join("\n"),
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
