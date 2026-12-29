// PRを出してからマージするまでの、毎回同じ手順を1つのコマンドで通す
// 使い方：pnpm run pr:open メモのファイル（記録の行、コミット、手元の確かめ、push、本文、下書きのPRまで。出した後の直しも同じコマンド）
//         pnpm run pr:land 番号（レビューが「問題なし」のPRに S10 を書き、下書きを外し、確かめが通るのを待ってマージする）
//         pnpm run pr:start 新-80（着手を知らせる。番号が無い時は「何を直すか」「だれの困りごと」「理由」の3つ。最初のコミットの前に使う）
// 何も飛ばさない。どちらも、今までの確かめ（lint、本文の確かめ、レビューの記録、PRの記録、ルールセット）を通し、1つでも通らなければ止まる
// 出どころ：オーナーの指示（2026-12-29 19:46）「決まった作業に関しては決定論的な処理にできる限り寄せるようにしてください。」
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseNote } from "./build-pr-body.mjs";
import { isTrustedReview, parseReview, sentAtOf } from "./check-pr-record.mjs";
import { execMaxBuffer } from "./exec-buffer.mjs";
import { gitIn, squashHeads, whyNotTake } from "./take-changes.mjs";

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

/** 使用量の記録の追記に1行足す。始まりは、メモの「開始」か、無ければ「着手」の時刻。前の行の終わりで埋めると、レビューを待った時間まで入る */
export function addUsageRow(
  text,
  { branch, date, time, start, role, work, calls },
) {
  const next =
    text ||
    `# 使用量の記録の追記（${branch}）\n\n| 日付 | 開始 | 終了 | 作業 | 担当 | トークン | 目安 | PR | 備考 |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- |\n`;
  const from = start.slice(0, 5);
  return `${next}| ${date} | ${from > time ? time : from} | ${time} | ${work} | ${role} | - | 目安：ツール呼び出し 約${calls}回 | - | 未完了（レビュー待ち） |\n`;
}

/** メモに足りない欄。logs は、記録の行を足す前の { work, usage } の中身 */
export function noteProblems(fields, { work, usage } = {}) {
  const found = ["題名", "種類", "セッション", "記録", "作業", "回数"]
    .filter((name) => !fields.get(name))
    .map((name) => `メモに「${name}：」がありません`);
  if (fields.get("回数") && !/^\d+$/.test(fields.get("回数")))
    found.push("メモの「回数：」は数字だけにします");
  if (usage && !fields.get("開始"))
    found.push(
      "2回目からは、メモに今回の直しを始めた時刻「開始：HH:MM」を書きます",
    );
  if (!usage && !fields.get("開始") && !fields.get("着手"))
    found.push("メモに「着手：」か「開始：」がありません");
  if (fields.get("記録") && work?.includes(`：${fields.get("記録")}\n`))
    found.push("メモの「記録：」が前と同じです。今回したことに書き換えます");
  return found;
}

/**
 * メモの「枝」と今のブランチから、新しいブランチを作るかを決める
 * 書いた枝でない所にいるまま出さない。前の作業のブランチから、中身の違うPRを出したことがある（#631）
 */
export function branchPlan({ wanted, current, dirty }) {
  if (!wanted || wanted === current) return { make: false };
  if (current && dirty)
    return {
      problem: `今のブランチは ${current} で、コミットしていない変更があります。「枝」に書いた ${wanted} は作っていません`,
    };
  return { make: true };
}

/** 最後のレビューの記録。{ id, at, role, session, commit, result … } */
export function lastReview(reviews) {
  return reviews
    .filter(isTrustedReview)
    .flatMap((r) => {
      const record = parseReview(r.body);
      return record
        ? [{ id: r.id, at: Date.parse(r.submitted_at), ...record }]
        : [];
    })
    .at(-1);
}

/**
 * 記録の形でない、止める意思のあるレビュー。人ごとの最後の判断が「変更を求める」のものと、
 * 最後の記録より後にオーナーが書いたもの。どちらも、読んで直すか、取り消されるまで進まない
 */
export function blockingReviews(reviews, last) {
  const trusted = reviews.filter(isTrustedReview);
  const latestBy = new Map(
    trusted
      .filter((r) => ["APPROVED", "CHANGES_REQUESTED"].includes(r.state))
      .map((r) => [r.user?.login, r]),
  );
  return trusted.filter(
    (r) =>
      (r.state === "CHANGES_REQUESTED" && latestBy.get(r.user?.login) === r) ||
      (r.author_association === "OWNER" &&
        r.state !== "APPROVED" &&
        Date.parse(r.submitted_at) > (last?.at ?? 0)),
  );
}

/** マージの前に足りないもの。reviews は GitHub のレビューの一覧（古い順） */
export function landProblems({ pull, reviews, comments = [] }) {
  const found = [];
  if (pull.state !== "open") found.push("PRが開いていません");
  if (pull.base.ref !== "main")
    found.push(
      "先が main ではありません。リリースPRはこのコマンドで入れません",
    );
  const last = lastReview(reviews);
  found.push(
    ...blockingReviews(reviews, last).map(
      (r) =>
        `${r.user?.login} のレビュー ${r.id} が止めています：${(r.body ?? "").slice(0, 200) || r.state}`,
    ),
  );
  found.push(
    ...comments
      .filter(
        (c) =>
          c.author_association === "OWNER" &&
          Date.parse(c.created_at) > (last?.at ?? 0),
      )
      .map(
        (c) =>
          `最後のレビューより後に、オーナーのコメント ${c.id} があります：${(c.body ?? "").slice(0, 200)}`,
      ),
  );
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
function check(name, command, args, { undo, ...options } = {}) {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    maxBuffer: execMaxBuffer,
    ...options,
  });
  if (result.status === 0) return result.stdout;
  undo?.();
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

/** 「決まった作業」のワークフローが routine ブランチに置いた差分のうち、作業ごとに受け取る場所 */
export const routinePaths = { 写真: ["public/about/images/*.webp"] };

/** 「取り込む」に書いたPRの番号。「#1、#2」の形でなければ undefined */
export const pullsToTake = (text) =>
  /^#\d+(、#\d+)*$/.test(text)
    ? text.split("、").map((n) => Number(n.slice(1)))
    : undefined;

/** Dependabot の開いているPRの差分を、今のブランチに当てる。ほかの人のPRは、中身を読んでから手で入れるものなので受けない */
function takePulls(git, numbers) {
  const heads = numbers.map((number) => {
    const pull = gh(`repos/${repo}/pulls/${number}`);
    if (
      pull.user.login !== "dependabot[bot]" ||
      pull.base.ref !== "main" ||
      pull.state !== "open"
    )
      fail([
        `#${number} は、main への Dependabot の開いているPRではありません`,
      ]);
    git("fetch", "-q", "origin", `pull/${number}/head`);
    return { title: `#${number}（${pull.title}）`, sha: pull.head.sha };
  });
  try {
    squashHeads(git, heads);
  } catch (error) {
    fail([error.message]);
  }
  console.log(`${heads.map((h) => h.title).join("、")} を当てました`);
}

/** 決まった作業の差分か Dependabot のPRを、今のブランチに当てる。もう自分のコミットがある時（直しを足す時）は当てない */
function takeRoutine(task) {
  const paths = routinePaths[task];
  const numbers = pullsToTake(task);
  if (!paths && !numbers)
    fail([
      `「取り込む」は、${Object.keys(routinePaths).join("、")} か、Dependabot のPRの番号（#1、#2）だけです`,
    ]);
  const git = gitIn(process.cwd());
  git("fetch", "-q", "origin", "main");
  const reason = whyNotTake(git);
  if (reason) {
    console.log(
      `${reason}、「${task}」は当てていません。入れ直す時は、新しいブランチで動かします`,
    );
    return;
  }
  if (numbers) return takePulls(git, numbers);
  run("git", ["fetch", "-q", "origin", "routine"]);
  const show = (path) =>
    execFileSync("git", ["show", `FETCH_HEAD:${path}`], {
      maxBuffer: execMaxBuffer,
    });
  const patch = show(`${task}.patch`);
  if (patch.length === 0)
    fail([`「${task}」の差分は空です。変わったものは無い`]);
  check(
    `「${task}」の取り込み`,
    "git",
    ["apply", "--3way", "--index", ...paths.map((p) => `--include=${p}`), "-"],
    { input: patch },
  );
  const taken = run("git", ["diff", "--cached", "--name-only"]).split("\n");
  const left = execFileSync("git", ["apply", "--numstat", "-z", "-"], {
    encoding: "utf8",
    input: patch,
    maxBuffer: execMaxBuffer,
  })
    .split("\0")
    .filter(Boolean)
    .map((l) => l.split("\t").at(-1))
    .filter((f) => !taken.includes(f));
  if (left.length > 0)
    console.log(`受け取る場所の外なので、入れなかった：${left.join("、")}`);
  console.log(
    `「${task}」の差分（main の ${show(`${task}.base`).toString().slice(0, 7)} で作ったもの）を当てました：\n${taken.join("\n")}`,
  );
}

function open(noteFile) {
  const { fields } = parseNote(readFileSync(noteFile, "utf8"));
  const wanted = fields.get("枝");
  const plan = branchPlan({
    wanted,
    current: run("git", ["branch", "--show-current"]),
    dirty: run("git", ["status", "--porcelain"]) !== "",
  });
  if (plan.problem) fail([plan.problem]);
  if (plan.make) {
    run("git", ["fetch", "-q", "origin", "main"]);
    run("git", ["switch", "-qc", wanted, "origin/main"]);
  }
  const branch = run("git", ["branch", "--show-current"]);
  if (!branch || branch === "main" || branch === "release")
    fail(["作業のブランチで動かします"]);
  const name = branch.replaceAll("/", "-");
  if (fields.get("取り込む")) takeRoutine(fields.get("取り込む"));
  const { date, time } = japanNow();
  const changed = run("git", ["status", "--porcelain"]) !== "";
  const workLog = `docs/changes/${name}.work-log.md`;
  const usageLog = `docs/changes/${name}.usage-log.md`;
  const read = (path) => (existsSync(path) ? readFileSync(path, "utf8") : "");
  // 秘密と個人情報の確かめを含む。push すると取り消せないので、変わったファイルの有無によらず、必ず push の前に動かす
  const checkHere = () => {
    check("lint", "pnpm", ["-s", "run", "lint"]);
    check("型の確かめ", "pnpm", ["-s", "run", "typecheck"]);
  };
  if (!changed) checkHere();
  else {
    fail(noteProblems(fields, { work: read(workLog), usage: read(usageLog) }));
    // 一度 push したものは取り消せない。新しいファイルは、自分で git add したものだけを入れる
    const strangers = run("git", ["ls-files", "--others", "--exclude-standard"])
      .split("\n")
      .filter((f) => f && f !== workLog && f !== usageLog);
    fail(
      strangers.map(
        (f) =>
          `${f} は新しいファイルです。入れるなら git add、要らなければ消します`,
      ),
    );
    // 記録の行を足してコミットする前に確かめる。落ちた時に、直してそのままやり直せるように
    checkHere();
    const before = new Map([workLog, usageLog].map((f) => [f, read(f)]));
    const role = fields.get("役割") ?? "開発";
    const row = { branch, date, time, role };
    writeFileSync(
      workLog,
      addWorkLogRow(read(workLog), { ...row, record: fields.get("記録") }),
    );
    writeFileSync(
      usageLog,
      addUsageRow(read(usageLog), {
        ...row,
        work: fields.get("作業"),
        calls: fields.get("回数"),
        start: fields.get("開始") ?? fields.get("着手"),
      }),
    );
    run("git", ["add", "-u"]);
    run("git", ["add", workLog, usageLog]);
    const trailer = process.env.KYNT_COMMIT_TRAILER;
    const title = fields.get("コミット") ?? fields.get("題名");
    // 書式は、コミットの前の仕組み（lint-staged）が直してからコミットに入れる
    check(
      "コミットの前の確かめ",
      "git",
      ["commit", "-qm", trailer ? `${title}\n\n${trailer}` : title],
      {
        // 足した行が残ると、やり直した時に「前と同じ」で止まるか、2行になる
        undo: () => {
          run("git", ["reset", "-q", "--", workLog, usageLog]);
          for (const [path, text] of before)
            if (text) writeFileSync(path, text);
            else rmSync(path, { force: true });
        },
      },
    );
  }
  check("追記の確かめ", "node", ["scripts/check-release-info.mjs"]);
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
  const { number } = pull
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
    `#${number} ${pull ? "を直しました" : "を下書きで出しました"}（${run("git", ["rev-parse", "--short=7", "HEAD"])}）`,
  );
}

function land(number) {
  const path = `repos/${repo}/pulls/${number}`;
  let pull = gh(path);
  const readReviews = () => {
    const reviews = gh(`${path}/reviews?per_page=100`);
    const since = new Date(lastReview(reviews)?.at ?? 0).toISOString();
    return {
      reviews,
      comments: gh(
        `repos/${repo}/issues/${number}/comments?since=${since}&per_page=100`,
      ),
    };
  };
  const { reviews, comments } = readReviews();
  fail(landProblems({ pull, reviews, comments }));
  const body = withReviewStep(pull.body, lastReview(reviews));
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
    // 待つ間に付いた差し戻しと、動いた先頭を拾う
    fail(landProblems({ pull, ...readReviews() }));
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

/** 着手を知らせる。Slack への知らせのワークフローを動かし、S13 に書く実行の番号を出す。最初のコミットの前に使う */
function start(args) {
  const [first, who, reason] = args;
  const inputs = /^\S+-\d+$/.test(first)
    ? { number: first }
    : { title: first, who, reason };
  if (!inputs.number && !(who && reason))
    fail([
      "候補の番号が無い時は、何を直すか、だれの困りごとか、理由の3つを書きます",
    ]);
  const since = Date.now() - 5000;
  run("gh", [
    "api",
    "-X",
    "POST",
    `repos/${repo}/actions/workflows/notice.yml/dispatches`,
    "-f",
    "ref=main",
    ...Object.entries(inputs).flatMap(([k, v]) => ["-f", `inputs[${k}]=${v}`]),
  ]);
  for (let i = 0; i < 20; i += 1) {
    pause(5);
    const found = gh(
      `repos/${repo}/actions/workflows/notice.yml/runs?event=workflow_dispatch&per_page=10`,
    ).workflow_runs.find(
      (r) =>
        Date.parse(r.created_at) >= since &&
        r.display_title === `着手：${first}`,
    );
    if (found?.status !== "completed") continue;
    if (found.conclusion !== "success")
      fail([`着手の知らせが ${found.conclusion} です：${found.html_url}`]);
    const { jobs } = gh(`repos/${repo}/actions/runs/${found.id}/jobs`);
    if (!sentAtOf(jobs)) {
      console.log(
        `Slack の設定が無いので、送っていません。スレッドに「着手：」で報告します：${found.html_url}`,
      );
      return;
    }
    console.log(`S13：着手の知らせ ${found.html_url}`);
    return;
  }
  fail(["着手の知らせが、まだ終わりません。Actions の一覧で確かめます"]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , command, target] = process.argv;
  if (command === "start" && target) start(process.argv.slice(3));
  else if (command === "open" && target) open(target);
  else if (command === "land" && /^\d+$/.test(target ?? "")) land(target);
  else {
    console.error(
      "使い方：node scripts/pr.mjs open メモのファイル か、node scripts/pr.mjs land 番号",
    );
    process.exit(2);
  }
}
