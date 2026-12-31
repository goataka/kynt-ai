// リリースPRの確かめが済んだ後に、実行の記録、リリース判断書、準拠とセキュリティの確認の下書きを作る（リリース前の手順の RP-01 から RP-12）
// 使い方：node scripts/release-record.mjs <リリースPRの番号>（下書きを作る）
//         node scripts/release-record.mjs <リリースPRの番号> --refresh（判断書の機械の項目を今の結果に替え、書き終えた手順の済んだ日時を入れる。「（書く）」を埋めた後）
// 機械で決まる値（SHA、件数、実行のリンク、入ったPR、増えた受け入れ基準、保存の形、確かめの仕組みの差）はすべて埋める。
// AIが読んで決める所だけを「（書く）」で残す。残ったまま出すと lint（check-release-info）が止める
// 14項目の結果は公開の基準のスクリプトの値で、このスクリプトは合否を決めない
// 出どころ：オーナーの指示（2026-12-29 19:46）「決まった作業に関しては決定論的な処理にできる限り寄せるようにしてください。」
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { execMaxBuffer } from "./exec-buffer.mjs";
import { criteria, securityItems } from "./release-criteria.mjs";
import { japanTime, passedCount, recordDone } from "./release-published.mjs";
import { prNumbers } from "./release-prs.mjs";
import { jobLog } from "./job-log.mjs";

export const todo = "（書く）";

/** package.json に固定した kynt-ai-team の版。無ければ undefined */
export const teamPinOf = (packageJson) =>
  JSON.parse(packageJson).devDependencies?.["kynt-ai-team"];

/** 公開の基準のスクリプトが出した表から、番号ごとの結果と根拠を読む */
export function criteriaOf(report) {
  return Object.fromEntries(
    [...report.matchAll(/^\| (\d+) \| [^|]+ \| ([^|]+) \| ([^|]*) \|$/gm)].map(
      ([, no, result, evidence]) => [no, [result.trim(), evidence.trim()]],
    ),
  );
}

/** 判断書の「1. 公開の基準」の表に、機械の結果を入れる。AIの項目と、機械で決まらなかった項目は書く所を残す */
export function fillCriteria(decision, results) {
  const byAi = new Set(criteria.filter((c) => c.how === "AI").map((c) => c.no));
  return decision.replace(
    /^(\| (\d+) \| [^|]+ \| [^|]+ \| [^|]+ \|) *\| *\|$/gm,
    (line, head, no) => {
      if (byAi.has(Number(no))) return `${head} ${todo} | ${todo} |`;
      const [result, evidence] = results[no] ?? ["確かめられない", todo];
      return `${head} ${result} | ${evidence} |`;
    },
  );
}

/** 判断書の機械の項目を、今の公開の基準の結果に替える。準拠とセキュリティの確認とレビューの記録ができた後に使う。AIの項目は変えない */
export function refreshCriteria(decision, results) {
  const byMachine = new Set(
    criteria.filter((c) => c.how === "機械").map((c) => c.no),
  );
  return decision.replace(
    /^(\| (\d+) \| [^|]+ \| [^|]+ \| 機械[^|]* \|) [^|]* \|[^|]*\|$/gm,
    (line, head, no) =>
      byMachine.has(Number(no)) && results[no]
        ? `${head} ${results[no].join(" | ")} |`
        : line,
  );
}

/**
 * 実行の記録の、AIが読んで決めた手順（RP-02、RP-07 から RP-12）の済んだ日時を入れる。書く所が残っている行には入れない
 * 下書きを作った時刻を全部の手順に入れると、済ませた時刻と合わない。凍結の時刻は公開の基準12の条件で、監査でも使う（#651 のレビュー）
 */
export function fillDoneTimes(record, at) {
  return record.replace(
    /^(\| RP-\d+ \| [^|]+ \| [^|]+ \|) （書く） \|(.*)$/gm,
    (line, head, rest) =>
      rest.includes(todo) ? line : `${head} ${at} |${rest}`,
  );
}

/** 法令の対応表の、行ごとの受け入れ基準。[番号, 基準の一覧] */
export const matrixRows = (text) =>
  new Map(
    [...text.matchAll(/^\| (L-\d+) \|(.*)$/gm)].map(([, id, rest]) => [
      id,
      { criteria: new Set(rest.match(/AC-[A-Z]+\d+/g) ?? []), text: rest },
    ]),
  );

/** 前の版から、増えた行、増えた受け入れ基準、ほかの所が変わった行 */
export function matrixChanges(before, after) {
  const old = matrixRows(before);
  const withoutCriteria = (t) => t.replaceAll(/AC-[A-Z]+\d+|[、\s]/g, "");
  return [...matrixRows(after)].flatMap(([id, row]) => {
    const prev = old.get(id);
    if (!prev) return [{ id, kind: "増えた行", added: [...row.criteria] }];
    const added = [...row.criteria].filter((c) => !prev.criteria.has(c));
    const reworded = withoutCriteria(prev.text) !== withoutCriteria(row.text);
    if (added.length === 0 && !reworded) return [];
    return [
      { id, kind: reworded ? "文が変わった行" : "基準が増えた行", added },
    ];
  });
}

/** 準拠の確認の下書き。変わった行の判断は、読んで書く */
export function complianceDraft({
  date,
  version,
  sha,
  edition,
  tests,
  changes,
  schema,
}) {
  return [
    `# ${date} 準拠の確認（${edition}回目、版 ${version} のリリースの前）`,
    "",
    `- 確かめた日：${date}`,
    "- 確かめた人：AI、法令の準拠",
    `- 対象の版：${sha}（版 ${version} の候補 \`rc/${version}\` の先頭）`,
    `- 対応表の版：${sha}`,
    `- テストの結果：${tests}`,
    `- きっかけ：版 ${version} のリリースの前の確認（[リリース前の手順](../../pre-release.md)の RP-08）`,
    "",
    "## 確かめた範囲",
    "",
    `\`git diff origin/release rc/${version}\`（公開中の版との差）で確かめた。`,
    "",
    `- **対応表**：${changes.length === 0 ? "変わった行は無い" : changes.map((c) => `${c.id}（${c.kind}${c.added.length > 0 ? `：${c.added.join("、")}` : ""}）`).join("、")}`,
    `- **保存**：${schema}`,
    `- **計算、記録、出し方**：${todo}`,
    "",
    "## 結果",
    "",
    "| ID | 結果 | 見つけたこと | Issue |",
    "| --- | --- | --- | --- |",
    ...changes.map((c) => `| ${c.id} | ${todo} | ${todo} | |`),
    `| 上のほかの行 | ${todo} | 変わっていない | |`,
    "",
    "## 改正の見張り",
    "",
    `- ${todo}`,
    "",
  ].join("\n");
}

/**
 * 候補のコミットの、いちばん新しい Security check の実行。失敗した実行も選ぶ
 * 前の版の成功した実行は選ばない。0.12.0 の時、候補の実行が失敗だったのに、前の版の成功を写した
 */
export function pickSecurityRun(runs, head) {
  const run = runs
    .filter((r) => r.head_sha === head && r.status === "completed")
    .sort((a, b) => a.run_number - b.run_number)
    .at(-1);
  if (!run)
    throw new Error(
      `候補の ${head.slice(0, 7)} の Security check が、まだ終わっていません。候補のブランチで動かしてください`,
    );
  return run;
}

/**
 * 画面を動かして確かめた時刻の書き方。始めと終わりを分ける
 * わけ：0.14.0 の記録は始めた時刻だけを書き、終わった時刻と読める書き方だった（#733 のレビュー、版 0.14.0 の振り返りの RT-54）
 */
export const triedTime = `確かめた時刻：始め ${todo}、終わり ${todo}`;

/** 画面で手を動かして試す項目。どの候補で試したかが要る */
const triedOnScreen = "SEC-12";

/**
 * 候補を進めた後に、前の候補のまま残っている所
 * 0.12.0 の時、前の候補の画面で試した SEC-12 の文が、進めた後の候補の記録にそのまま残った（#676 のレビュー）
 */
export function staleCandidateProblems({ record, decision, security }, sha) {
  const lineOf = (text, head) =>
    text.split("\n").find((line) => line.startsWith(head)) ?? "";
  return [
    ["実行の記録の「リリース候補」", lineOf(record, "- **リリース候補**")],
    ["判断書の「公開する版」", lineOf(decision, "- **公開する版**")],
    // 画面の写真も、候補を進めると古くなる（#680 のレビュー）
    [
      "実行の記録の RP-07（進めた候補の画面を見直し、その SHA を書く）",
      lineOf(record, "| RP-07 |"),
    ],
    [
      `セキュリティの確認の ${triedOnScreen}（進めた候補で試し直し、その SHA を書く）`,
      lineOf(security, `| ${triedOnScreen} |`),
    ],
  ]
    .filter(([, line]) => !line.includes(sha))
    .map(([name]) => name);
}

/** セキュリティの確認の下書き。Security check の実行の表を写す。チェックリストの項目は必ず全部の行を作り、読めない行と、機械で確かめられない行は、読んで書く */
export function securityDraft({ date, version, sha, run, table, items }) {
  const found = new Map(
    [...table.matchAll(/^\| (SEC-\d+) \| ([^|]+) \| ([^|]*) \|/gm)].map(
      ([, id, result, note]) => [id, [result.trim(), note.trim()]],
    ),
  );
  const rows = items.map((id) => {
    const [result, note] = found.get(id) ?? [];
    if (id === triedOnScreen)
      return `| ${id} | ${todo} | 候補の ${sha} を組み立てた画面で試した：${todo}。${triedTime} | |`;
    return result === "満たす" || result === "満たさない"
      ? `| ${id} | ${result} | ${note} | |`
      : `| ${id} | ${todo} | ${todo} | |`;
  });
  return [
    `# ${date} 情報セキュリティの確認（版 ${version} のリリースの前）`,
    "",
    `- 確かめた日：${date}`,
    "- 確かめた人：AI、セキュリティ",
    `- 対象の版：${sha}（版 ${version} の候補 \`rc/${version}\` の先頭）`,
    `- きっかけ：版 ${version} のリリースの前の確認（[リリース前の手順](../../pre-release.md)の RP-09）`,
    `- 機械の項目の実行：${run}`,
    "",
    "## 結果",
    "",
    "| ID | 結果 | 見つけたこと | Issue |",
    "| --- | --- | --- | --- |",
    ...rows,
    "",
    "## 残っている弱い所",
    "",
    `- ${todo}`,
    "",
  ].join("\n");
}

/** ひな形の説明の文を、この版の値に替える */
export function fillHeader(template, values) {
  return Object.entries(values).reduce((text, [label, value]) => {
    const line = new RegExp(`^- \\*\\*${label}\\*\\*：.*$`, "m");
    if (!line.test(text)) throw new Error(`ひな形に「${label}」がありません`);
    return text.replace(line, () => `- **${label}**：${value}`);
  }, template);
}

function main() {
  const pr = process.argv[2];
  if (!/^\d+$/.test(pr ?? "")) {
    console.error(
      "使い方：node scripts/release-record.mjs <リリースPRの番号> [--refresh]",
    );
    process.exit(2);
  }
  const refresh = process.argv[3] === "--refresh";
  const repo = process.env.GITHUB_REPOSITORY ?? "goataka/kynt-ai";
  const url = `https://github.com/${repo}`;
  const run = (command, args) =>
    execFileSync(command, args, {
      encoding: "utf8",
      maxBuffer: execMaxBuffer,
      stdio: "pipe",
    });
  const git = (...args) => run("git", args).trim();
  const gh = (path) => JSON.parse(run("gh", ["api", path]));
  // 失敗したジョブの表も読む時は、conclusions に failure を足す
  const logsOf = (runId, name, conclusions = ["success"]) =>
    gh(`repos/${repo}/actions/runs/${runId}/jobs?per_page=100`)
      .jobs.filter(
        (j) => name.test(j.name) && conclusions.includes(j.conclusion),
      )
      .map((j) => jobLog(run, repo, j.id));

  const pull = gh(`repos/${repo}/pulls/${pr}`);
  const version = /^rc\/(\d+\.\d+\.\d+)$/.exec(pull.head.ref)?.[1];
  if (!version || pull.base.ref !== "release")
    throw new Error(
      `#${pr} は rc/版 から release へのリリースPRではありません`,
    );
  const head = pull.head.sha;
  const sha = head.slice(0, 7);
  git("fetch", "-q", "origin", "release", "main", `pull/${pr}/head`);
  // 2つ目の引数は、公開した後に試す時の、前に公開した版のコミット
  const release = git(
    "rev-parse",
    refresh ? "origin/release" : (process.argv[3] ?? "origin/release"),
  );
  const before = git("rev-parse", `${release}^2`);
  const show = (commit, path) => {
    try {
      return git("show", `${commit}:${path}`);
    } catch {
      return "";
    }
  };
  const previous = JSON.parse(show(release, "package.json")).version;
  const targets = {
    record: `docs/records/releases/${version}.md`,
    decision: `docs/release-decision/${version}.md`,
  };
  const criteriaNow = () =>
    criteriaOf(run("node", ["scripts/release-criteria.mjs", "--pr", pr]));
  if (refresh) {
    const directory = "docs/security/audits";
    const audit = readdirSync(directory)
      .map((f) => readFileSync(`${directory}/${f}`, "utf8"))
      .find((text) => text.includes(`\n- 対象の版：${sha}`));
    if (!audit)
      throw new Error(
        `候補の ${sha} を対象にしたセキュリティの確認がありません`,
      );
    const stale = staleCandidateProblems(
      {
        record: readFileSync(targets.record, "utf8"),
        decision: readFileSync(targets.decision, "utf8"),
        security: audit,
      },
      sha,
    );
    if (stale.length > 0)
      throw new Error(
        `候補の ${sha} が書かれていません：\n- ${stale.join("\n- ")}`,
      );
    const results = criteriaNow();
    writeFileSync(
      targets.decision,
      refreshCriteria(readFileSync(targets.decision, "utf8"), results),
    );
    writeFileSync(
      targets.record,
      fillDoneTimes(
        readFileSync(targets.record, "utf8"),
        japanTime(new Date().toISOString()),
      ),
    );
    run("npx", [
      "--no",
      "--",
      "prettier",
      "--write",
      targets.decision,
      targets.record,
    ]);
    const rest = Object.entries(results).filter(
      ([no, [result]]) =>
        result !== "クリア" && ![11, 12, 14].includes(Number(no)),
    );
    console.log(
      rest.length === 0
        ? "機械の項目はすべてクリア"
        : rest.map(([no, r]) => `基準${no}：${r.join("、")}`).join("\n"),
    );
    return;
  }
  for (const path of Object.values(targets))
    if (existsSync(path)) throw new Error(`${path} がもうあります`);

  const runs = gh(
    `repos/${repo}/actions/runs?head_sha=${head}&event=pull_request&per_page=100`,
  ).workflow_runs.filter((r) => r.conclusion === "success");
  const lastRun = (file) =>
    runs
      .filter((r) => r.path === `.github/workflows/${file}`)
      .sort((a, b) => a.run_number - b.run_number)
      .at(-1);
  const ci = lastRun("ci.yml");
  const e2e = lastRun("e2e.yml");
  if (!ci || !e2e)
    throw new Error("リリースPRの check か e2e が、まだ成功していません");
  const plain = (log) => log.replaceAll(/\u001b\[[\d;]*m/g, "");
  const unit = logsOf(ci.id, /^check$/)
    .map(plain)
    .join("\n");
  const count = (label) =>
    new RegExp(`${label}\\s+(\\d+) passed`).exec(unit)?.[1] ?? todo;
  const tests = `単体テストは ${count("Test Files")}ファイル、${count("Tests")}件が通る`;
  const e2eLogs = logsOf(e2e.id, /^e2e-part/).map(plain);
  const passed = passedCount(e2eLogs) ?? todo;
  const photos = e2eLogs.join("\n").split("title=紹介ページの写真").length - 1;

  const results = criteriaNow();
  const numbers = prNumbers(
    git("log", "--first-parent", "--format=%s", `${before}..${head}`),
  );
  const changes = matrixChanges(
    show(before, "docs/compliance/legal-matrix.md"),
    show(head, "docs/compliance/legal-matrix.md"),
  );
  const defects = git(
    "diff",
    "--diff-filter=A",
    "--name-only",
    `${before}..${head}`,
    "--",
    "docs/records/defects",
  )
    .split("\n")
    .flatMap((f) => /(D-\d+)\.md$/.exec(f)?.[1] ?? []);
  const checkFiles = [
    ".github/workflows/pr-record.yml",
    ".github/actions/team-scripts/action.yml",
    "scripts/exec-buffer.mjs",
  ];
  const checksChanged = [
    ...git("diff", "--name-only", release, head, "--", ...checkFiles)
      .split("\n")
      .filter(Boolean),
    // PRの記録の確かめは、package.json に固定した kynt-ai-team の版で動く
    ...(teamPinOf(show(release, "package.json")) ===
    teamPinOf(show(head, "package.json"))
      ? []
      : ["package.json に固定した kynt-ai-team の版"]),
  ];
  const open = gh(`repos/${repo}/pulls?state=open&per_page=100`)
    .filter((p) => p.number !== Number(pr))
    .map((p) => `#${p.number}`);
  const versionCommit = git(
    "log",
    "-1",
    "--format=%h %cI %s",
    head,
    "--",
    "package.json",
  );
  const versionPr = /\(#(\d+)\)$/.exec(versionCommit)?.[1];
  const schema = results[6]?.[1] ?? todo;
  const today = japanTime(new Date().toISOString());
  const date = today.slice(0, 10);
  const link = (title, id) => `[${title}](${url}/actions/runs/${id})`;
  const pullLink = (n) => `[#${n}](${url}/pull/${n})`;

  // 準拠とセキュリティの確認。この候補を対象にした記録がもうあれば、それを使う
  const auditPath = (directory, text) => {
    const found = readdirSync(directory).find((f) =>
      readFileSync(`${directory}/${f}`, "utf8").includes(
        `\n- 対象の版：${sha}`,
      ),
    );
    if (found) return `${directory}/${found}`;
    const names = [`${date}.md`, `${date}-${version}.md`];
    const name = names.find((n) => !existsSync(`${directory}/${n}`));
    writeFileSync(`${directory}/${name}`, text());
    return `${directory}/${name}`;
  };
  const compliance = auditPath("docs/compliance/audits", () =>
    complianceDraft({
      date,
      version,
      sha,
      tests,
      changes,
      schema,
      edition:
        readdirSync("docs/compliance/audits").filter((f) => /^\d{4}/.test(f))
          .length + 1,
    }),
  );
  const securityRun = pickSecurityRun(
    gh(
      `repos/${repo}/actions/workflows/security-check.yml/runs?head_sha=${head}&per_page=100`,
    ).workflow_runs,
    head,
  );
  const securityLog = logsOf(securityRun.id, /./, ["success", "failure"])
    .join("\n")
    .replaceAll(/^\S+Z /gm, "");
  const security = auditPath("docs/security/audits", () =>
    securityDraft({
      date,
      version,
      sha,
      table: securityLog,
      items: securityItems(readFileSync("docs/security/checklist.md", "utf8")),
      run: `${link("Security check", securityRun.id)}（候補の ${securityRun.head_sha.slice(0, 7)}、${japanTime(securityRun.created_at)}）${securityRun.conclusion === "success" ? "" : `。この実行は成功していない。わけと直しを書く：${todo}`}`,
    }),
  );

  // release を取り込んだ候補では、release だけの直しが黙って消えていないかを、人が見る
  const main = git("rev-parse", `${head}^1`);
  const mergedRelease =
    git("rev-list", "--parents", "-n1", head).split(" ").length === 3;
  const releaseOnly = mergedRelease
    ? git("log", "--no-merges", "--format=%h", release, "--not", main)
        .split("\n")
        .filter(Boolean)
        .join("、")
    : "";
  const role = "リリース管理";
  // 済んだ日時。機械で分かる手順は、マージ、PR、実行の時刻。ほかは、書き終えた後の --refresh が入れる
  const frozenAt = japanTime(versionCommit.split(" ")[1]);
  const doneAt = {
    "RP-01": frozenAt,
    "RP-03": frozenAt,
    "RP-04": japanTime(pull.created_at),
    "RP-05": today,
    "RP-06": japanTime([ci.updated_at, e2e.updated_at].sort().at(-1)),
  };
  const rows = {
    "RP-01": [
      role,
      `main の ${versionPr ? pullLink(versionPr) : versionCommit} のマージで凍結した。検証の役の新しい返事：${todo}`,
      versionPr ? pullLink(versionPr) : todo,
    ],
    "RP-02": [
      "計画",
      `開いているPR：${open.length > 0 ? open.join("、") : "無い"}。残してよい理由：${todo}`,
      "開いているPRの一覧",
    ],
    "RP-03": [
      role,
      `版を ${version} にし、リリースノートとリリース情報のページを新しい版にした（\`scripts/release-version.mjs\`）。紹介ページの写真は、今の画面と違う知らせが${photos}件`,
      versionPr ? pullLink(versionPr) : todo,
    ],
    "RP-04": [
      role,
      `先頭は \`${sha}\`。確かめの仕組みは、前の版の後に${checksChanged.length > 0 ? ` ${checksChanged.join("、")} が変わっている` : "変わっていない"}${releaseOnly ? `。\`release\` を取り込んだ。\`release\` だけにあるコミット（${releaseOnly}）が、どれも main にもあること：${todo}` : ""}`,
      pullLink(pr),
    ],
    "RP-05": [
      "品質",
      `入るPRは${numbers.length}件（${numbers.map((n) => `#${n}`).join("、")}）。${results[8]?.join("：") ?? todo}`,
      "公開の基準の8",
    ],
    "RP-06": [
      "品質",
      `全E2E が${passed}件すべて通った（Chrome、Firefox、Safari、スマートフォン）。${tests}`,
      `${link("check", ci.id)}、${link("E2E", e2e.id)}`,
    ],
    "RP-07": [
      "品質、利用者目線、UI/UX デザイン",
      `${results[7]?.join("：") ?? todo}。候補の ${sha} の画面を見て確かめたこと：${todo}。${triedTime}`,
      "公開の基準の7",
    ],
    "RP-08": [
      "法令の準拠",
      `対応表で変わった行は${changes.length}件。結果：${todo}`,
      `[準拠の確認](../../${compliance.slice("docs/".length)})`,
    ],
    "RP-09": [
      "セキュリティ",
      `結果：${todo}`,
      `[セキュリティの確認](../../${security.slice("docs/".length)})`,
    ],
    "RP-10": [
      "文書、利用者目線、導入支援",
      `リリースノートとリリース情報のページの版と機能の名前が合う（公開の基準の5：${results[5]?.[0] ?? todo}）。画面と文書が合うかを見た結果：${todo}`,
      "[リリースノート](../../release-notes.md)",
    ],
    "RP-11": [
      "リリース管理、運用",
      `戻す先は版 ${previous} の \`${release.slice(0, 7)}\`。${schema}。足した値と設定を、前の版がどう扱うか：${todo}。前の版の画面で開いた時：${triedTime}`,
      `[判断書の4](../../release-decision/${version}.md#4-リスクと対策)`,
    ],
    "RP-12": [
      role,
      "リリース判断書を作った。機械の項目は、公開の基準のスクリプトの結果",
      `[リリース判断書](../../release-decision/${version}.md)`,
    ],
  };
  const record = fillHeader(
    readFileSync("docs/records/releases/TEMPLATE.md", "utf8").replaceAll(
      "X.Y.Z",
      version,
    ),
    {
      リリース候補: `\`rc/${version}\`、先頭のSHA \`${head}\``,
      前に公開した版: `\`${release}\`（版 ${previous}）`,
      リリースPR: pullLink(pr),
    },
  );
  writeFileSync(
    targets.record,
    Object.entries(rows).reduce(
      (text, [id, [who, result, evidence]]) =>
        recordDone(text, id, {
          at: doneAt[id] ?? todo,
          role: who,
          result,
          evidence,
          // 公開の基準8がクリアでなければ、入るPRの確かめは済んでいない
          state:
            id === "RP-05" && results[8]?.[0] !== "クリア" ? "途中" : "済み",
        }),
      record,
    ),
  );
  const decision = fillHeader(
    readFileSync("docs/release-decision/TEMPLATE.md", "utf8").replaceAll(
      "X.Y.Z",
      version,
    ),
    {
      判定: `判定の前。リリースPR ${pullLink(pr)}`,
      公開する版: `\`${sha}\`（\`rc/${version}\` の先頭）。今公開しているのは版 ${previous} の \`${release.slice(0, 7)}\``,
      公開の前に触れる場所:
        "[確認用の場所](https://goataka.github.io/kynt-ai/preview/app/)（main の版）",
      書いた日と役割: `${date}、リリース管理（AI）`,
    },
  );
  const facts = {
    機能: [
      "済み",
      `${tests}。リリースPRの全部の E2E ${passed}件が通る`,
      link("E2E", e2e.id),
    ],
    受け入れ基準: [todo, results[7]?.[1] ?? todo, "公開の基準の7"],
    不具合の直し: [
      todo,
      `この版で記録した不具合は${defects.length}件${defects.length > 0 ? `（${defects.join("、")}）` : ""}。${todo}`,
      "[不具合の記録](../records/defects/README.md)",
    ],
    法令の準拠: [
      todo,
      `対応表で変わった行は${changes.length}件`,
      `[準拠の確認](../${compliance.slice("docs/".length)})`,
    ],
    セキュリティ: [
      todo,
      todo,
      `[セキュリティの確認](../${security.slice("docs/".length)})`,
    ],
    データと切り戻し: [
      todo,
      `${schema}。${todo}`,
      "[下の戻し方](#4-リスクと対策)",
    ],
    公開の仕組み: [
      "公開の後",
      "公開して初めて確かめられる",
      "[リリースの手順](../manual/release-procedure.md#公開の後の確かめ)",
    ],
    レビュー: [
      todo,
      results[8]?.[1] ?? todo,
      `[実行の記録の RP-05](../records/releases/${version}.md)`,
    ],
  };
  writeFileSync(
    targets.decision,
    Object.entries(facts).reduce(
      (text, [name, cells]) =>
        text.replace(
          new RegExp(`^\\| ${name} \\| *\\| *\\| *\\|$`, "m"),
          () => `| ${name} | ${cells.join(" | ")} |`,
        ),
      fillCriteria(decision, results),
    ),
  );
  const files = [targets.record, targets.decision, compliance, security];
  run("npx", ["--no", "--", "prettier", "--write", ...files]);
  for (const file of files) {
    const rest = readFileSync(file, "utf8").split(todo).length - 1;
    console.log(`${file}：書く所 ${rest}か所`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
