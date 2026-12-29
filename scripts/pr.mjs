// PRを出してからマージするまでの、毎回同じ手順を1つのコマンドで通す
// 使い方：pnpm run pr:open メモのファイル（記録の行、コミット、手元の確かめ、push、本文、下書きのPRまで。出した後の直しも同じコマンド）
//         pnpm run pr:land 番号（レビューが「問題なし」のPRに S10 を書き、下書きを外し、確かめが通るのを待ってマージする）
// 何も飛ばさない。どちらも、今までの確かめ（lint、本文の確かめ、レビューの記録、PRの記録、ルールセット）を通し、1つでも通らなければ止まる
// 出どころ：オーナーの指示（2026-12-29 19:46）「決まった作業に関しては決定論的な処理にできる限り寄せるようにしてください。」
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseNote } from "./build-pr-body.mjs";
import { isTrustedReview, parseReview } from "./check-pr-record.mjs";
import { execMaxBuffer } from "./exec-buffer.mjs";

/** 今の日本の日付と時刻 */
export function japanNow(now = Date.now()) {
  const text = new Date(now + 9 * 60 * 60 * 1000).toISOString();
  return { date: text.slice(0, 10), time: text.slice(11, 16) };
}

/** 作業記録の追記に1行足す。同じ文の行がもうあれば足さない（コマンドをやり直した時に2行にしない） */
export function addWorkLogRow(text, { branch, date, time, role, record }) {
  if (text.includes(` AI、${role}：${record}\n`)) return text;
  let next = text || `# 作業記録の追記（${branch}）\n`;
  if (!new RegExp(`^## ${date}$`, "m").test(next)) next += `\n## ${date}\n\n`;
  return `${next}- ${time} AI、${role}：${record}\n`;
}

/** 使用量の記録の追記に1行足す。始まりは、この日の前の行の終わりか、着手の時刻 */
export function addUsageRow(text, { branch, date, time, start, work, calls }) {
  const next =
    text ||
    `# 使用量の記録の追記（${branch}）\n\n| 日付 | 開始 | 終了 | 作業 | 担当 | トークン | 目安 | PR | 備考 |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- |\n`;
  const before = [
    ...next.matchAll(/^\| ([\d-]{10}) \| [^|]+ \| ([\d:]{5}) \|/gm),
  ]
    .filter(([, day]) => day === date)
    .at(-1)?.[2];
  const from = before ?? start?.slice(0, 5) ?? time;
  return `${next}| ${date} | ${from > time ? time : from} | ${time} | ${work} | 開発 | - | 目安：ツール呼び出し 約${calls}回 | - | 完了 |\n`;
}

/** メモに足りない欄 */
export function noteProblems(fields) {
  return ["題名", "種類", "セッション", "記録", "作業", "回数"]
    .filter((name) => !fields.get(name))
    .map((name) => `メモに「${name}：」がありません`)
    .concat(
      fields.get("回数") && !/^\d+$/.test(fields.get("回数"))
        ? ["メモの「回数：」は数字だけにします"]
        : [],
    );
}

/** マージの前に足りないもの。reviews は GitHub のレビューの一覧（古い順） */
export function landProblems({ pull, reviews }) {
  const found = [];
  if (pull.state !== "open") found.push("PRが開いていません");
  if (pull.base.ref !== "main")
    found.push(
      "先が main ではありません。リリースPRはこのコマンドで入れません",
    );
  const last = reviews
    .filter(isTrustedReview)
    .map((r) => ({ id: r.id, ...parseReview(r.body) }))
    .filter((r) => r.result !== undefined || r.role !== undefined)
    .at(-1);
  if (!last) return [...found, "レビューの記録がありません"];
  if (last.result !== "問題なし")
    found.push(`最後のレビュー ${last.id} の結果が「${last.result}」です`);
  if (!last.commit || !pull.head.sha.startsWith(last.commit))
    found.push(
      `レビューが見たコミット ${last.commit ?? "無し"} が、今の先頭 ${pull.head.sha.slice(0, 7)} と違います`,
    );
  return found;
}

/** 本文の手順の記録に S10 の行を入れる。もうあれば、今のレビューの行に替える */
export function withReviewStep(body, { id, session, commit }) {
  const line = `- [x] S10 別のセッションのレビュー：レビューの役（${session}）が ${commit.slice(0, 7)} を見て「問題なし」（レビュー ${id}）`;
  const lines = body
    .replaceAll("\r", "")
    .split("\n")
    .filter((l) => !/^- \[x\] S10[ ：]/.test(l));
  const after = lines.findIndex((l) => /^- \[x\] S1[1-3][ ：]/.test(l));
  const last = lines.findLastIndex((l) => /^- \[x\] S\d+[ ：]/.test(l));
  if (last < 0) throw new Error("本文に「手順の記録」の行がありません");
  lines.splice(after >= 0 ? after : last + 1, 0, line);
  return lines.join("\n");
}

/** since より後にできた「PRの記録」の実行のうち、いちばん新しいもの。下書きの間に飛ばされた実行は、何も確かめていないので数えない */
export function lastRecordRun(runs, since) {
  return runs
    .filter(
      (r) =>
        r.name === "PRの記録" &&
        r.conclusion !== "skipped" &&
        Date.parse(r.created_at) >= Date.parse(since),
    )
    .sort((a, b) => a.run_number - b.run_number)
    .at(-1);
}

const repo = process.env.GH_REPO ?? "goataka/kynt-ai";

function run(command, args, options = {}) {
  return execFileSync(command, args, {
    encoding: "utf8",
    maxBuffer: execMaxBuffer,
    stdio: ["ignore", "pipe", "inherit"],
    ...options,
  }).trim();
}

const gh = (...args) => {
  const out = run("gh", ["api", ...args]);
  return out ? JSON.parse(out) : undefined;
};

/** 通った時は何も出さず、落ちた時だけ終わりの行を出して止まる。長い出力を読まずに済むように */
function check(name, command, args, options = {}) {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    maxBuffer: execMaxBuffer,
    ...options,
  });
  if (result.status === 0) return result.stdout;
  const lines = `${result.stdout}\n${result.stderr}`
    .split("\n")
    .filter((l) => l.trim() && !/ELIFECYCLE|^\$ |^> /.test(l));
  console.error(`${name}で止まりました：\n${lines.slice(-15).join("\n")}`);
  process.exit(1);
}

function fail(problems) {
  if (problems.length === 0) return;
  for (const problem of problems) console.error(`- ${problem}`);
  process.exit(1);
}

function pause(seconds) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, seconds * 1000);
}

function open(noteFile) {
  const { fields } = parseNote(readFileSync(noteFile, "utf8"));
  fail(noteProblems(fields));
  const branch = run("git", ["branch", "--show-current"]);
  if (!branch || branch === "main" || branch === "release")
    fail(["作業のブランチで動かします"]);
  const name = branch.replaceAll("/", "-");
  const { date, time } = japanNow();
  const changed = run("git", ["status", "--porcelain"]) !== "";
  const logs = [
    [`docs/changes/${name}.work-log.md`, addWorkLogRow],
    [`docs/changes/${name}.usage-log.md`, addUsageRow],
  ];
  if (changed) {
    const row = {
      branch,
      date,
      time,
      role: fields.get("役割") ?? "開発",
      record: fields.get("記録"),
      work: fields.get("作業"),
      calls: fields.get("回数"),
      start: fields.get("着手"),
    };
    for (const [path, add] of logs)
      writeFileSync(
        path,
        add(existsSync(path) ? readFileSync(path, "utf8") : "", row),
      );
    run("git", ["add", "-A"]);
    const trailer = process.env.KYNT_COMMIT_TRAILER;
    const title = fields.get("コミット") ?? fields.get("題名");
    // 書式は、コミットの前の仕組み（lint-staged）が直してからコミットに入れる
    check("コミットの前の確かめ", "git", [
      "commit",
      "-qm",
      trailer ? `${title}\n\n${trailer}` : title,
    ]);
  }
  check("lint", "pnpm", ["-s", "run", "lint"]);
  const base = run("git", ["merge-base", "origin/main", "HEAD"]);
  for (const script of ["check-append-only", "check-record-times"])
    check(script, "node", [`scripts/${script}.mjs`, base]);
  const bodyFile = join(tmpdir(), `pr-body-${name}.md`);
  writeFileSync(
    bodyFile,
    check("本文の組み立て", "node", ["scripts/build-pr-body.mjs", noteFile]),
  );
  check("本文の確かめ", "node", ["scripts/check-pr-body.mjs", bodyFile]);
  check("push", "git", ["push", "-qu", "origin", branch]);
  const [owner] = repo.split("/");
  const [pull] = gh(
    `repos/${repo}/pulls?state=open&head=${owner}:${encodeURIComponent(branch)}`,
  );
  const title = fields.get("題名");
  const { number, head } = pull
    ? gh(
        "-X",
        "PATCH",
        `repos/${repo}/pulls/${pull.number}`,
        "-f",
        `title=${title}`,
        "-F",
        `body=@${bodyFile}`,
      )
    : gh(
        "-X",
        "POST",
        `repos/${repo}/pulls`,
        "-f",
        `title=${title}`,
        "-f",
        `head=${branch}`,
        "-f",
        "base=main",
        "-F",
        "draft=true",
        "-F",
        `body=@${bodyFile}`,
      );
  console.log(
    `#${number} ${pull ? "を直しました" : "を下書きで出しました"}（${head.sha.slice(0, 7)}）`,
  );
}

function land(number) {
  const path = `repos/${repo}/pulls/${number}`;
  let pull = gh(path);
  const reviews = gh(`${path}/reviews?per_page=100`);
  fail(landProblems({ pull, reviews }));
  const review = reviews
    .filter((r) => isTrustedReview(r) && parseReview(r.body))
    .at(-1);
  const body = withReviewStep(pull.body, {
    id: review.id,
    ...parseReview(review.body),
  });
  const rewritten = body !== pull.body.replaceAll("\r", "");
  // 本文を直すか下書きを外すと、新しい「PRの記録」が動く。その前の実行は見ない
  const since =
    rewritten || pull.draft
      ? new Date(Date.now() - 5000).toISOString()
      : "2026-01-01T00:00:00Z";
  if (rewritten) {
    const bodyFile = join(tmpdir(), `pr-land-${number}.md`);
    writeFileSync(bodyFile, body);
    gh("-X", "PATCH", path, "-F", `body=@${bodyFile}`);
  }
  // 下書きの間の「PRの記録」は飛ばされ、成功として扱われる。外した後に始まった実行だけを見る（docs/process.md の「下書きを外した後の隙」）
  if (pull.draft) gh("-X", "POST", `${path}/ccr/ready_for_review`);
  const sha = pull.head.sha;
  for (let i = 0; i < 20; i += 1) {
    pause(5);
    const record = lastRecordRun(
      gh(
        `repos/${repo}/actions/runs?head_sha=${sha}&event=pull_request&per_page=100`,
      ).workflow_runs,
      since,
    );
    if (record?.status !== "completed") continue;
    if (record.conclusion !== "success")
      fail([`PRの記録が ${record.conclusion} です：${record.html_url}`]);
    pull = gh(path);
    // clean は、ルールセットの必須の確かめがすべて通った時だけ。通っていなければ、マージせずに待つ
    if (pull.mergeable_state !== "clean") continue;
    if (pull.head.sha !== sha) fail(["待つ間に先頭のコミットが変わりました"]);
    const merged = gh(
      "-X",
      "PUT",
      `${path}/merge`,
      "-f",
      "merge_method=squash",
      "-f",
      `sha=${sha}`,
      "-f",
      `commit_title=${pull.title} (#${number})`,
    );
    console.log(`#${number} をマージしました（${merged.sha.slice(0, 7)}）`);
    return;
  }
  fail([
    `まだマージできません（${pull.mergeable_state}）。確かめが終わってから、もう一度動かします`,
  ]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , command, target] = process.argv;
  if (command === "open" && target) open(target);
  else if (command === "land" && /^\d+$/.test(target ?? "")) land(target);
  else {
    console.error(
      "使い方：node scripts/pr.mjs open メモのファイル か、node scripts/pr.mjs land 番号",
    );
    process.exit(2);
  }
}
