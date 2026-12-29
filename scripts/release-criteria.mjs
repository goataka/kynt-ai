// 公開の基準（14項目）のうち、機械で判定できる項目の合否を出す。リリース判断書の「1. 公開の基準」に使う
// 使い方：node scripts/release-criteria.mjs --pr <リリースPRの番号> [--rc <リリース候補を出した場所>] [--verdict <判定を書くファイル>]
// - --verdict には「公開の判定」（公開してよいか）と理由を書く。ワークフローが、先頭のコミットの印にする
// - リリース候補のファイルは --rc の場所から読むだけで、そこにあるスクリプトは動かさない（このスクリプトは main の版で動く）
// - 準拠の確認とセキュリティの確認の記録は、このスクリプトを動かす場所（main）から、対象の版がリリース候補の先頭のものを読む
// - 結果は「クリア」「未達」「確かめられない」。確かめられない項目はクリアに数えない。11、12、14 はAIが判断書に書く
// 出どころは、オーナーの指示（2026-12-24 19:26）「判断は曖昧なので、基準をクリアしているかを次からはお願いします。」と、
// 14項目の案（AIが作った）へのオーナーの👍（2026-12-24 20:59）。手順は docs/pre-release.md の RP-12
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { execMaxBuffer } from "./exec-buffer.mjs";
import {
  compareFeatures,
  featuresInPage,
  featuresInReleaseNotes,
  versionInPage,
  versionInReleaseNotes,
} from "./check-release-info.mjs";
import { missingCriteria } from "./check-ac-matrix.mjs";
import {
  allCriteria,
  exempt,
  testedCriteria,
} from "./check-compliance-tests.mjs";
import { latestRun } from "kynt-ai-team/scripts/check-head-checks.mjs";
import { prNumbers } from "./release-prs.mjs";
import {
  authorSession,
  isTrustedReview,
  trustedAssociations,
} from "kynt-ai-team/scripts/check-pr-record.mjs";

export const CLEAR = "クリア";
export const FAILED = "未達";
export const UNKNOWN = "確かめられない";
export const BY_AI = "AIが確かめる";

/** 公開の基準の14項目。how は「機械」か「AI」 */
export const criteria = [
  { no: 1, name: "単体テストと lint", how: "機械" },
  { no: 2, name: "画面の自動確認", how: "機械" },
  { no: 3, name: "秘密の検出", how: "機械" },
  { no: 4, name: "依存の脆弱性", how: "機械" },
  { no: 5, name: "版の一致", how: "機械" },
  { no: 6, name: "保存の形", how: "機械" },
  { no: 7, name: "受け入れ基準のテスト", how: "機械" },
  { no: 8, name: "入るPRの手順", how: "機械" },
  { no: 9, name: "法令の準拠", how: "機械" },
  { no: 10, name: "セキュリティ", how: "機械" },
  { no: 11, name: "重い不具合", how: "AI" },
  { no: 12, name: "検証の結果", how: "AI" },
  { no: 13, name: "レビュー役の確認", how: "機械" },
  { no: 14, name: "費用", how: "AI" },
];

/** チェックの実行の一覧から、名前の合う最新の結果を合否にする */
export function checkRunResult(runs, name) {
  const latest = latestRun(runs, name);
  if (!latest) return [UNKNOWN, `${name} の実行がありません`];
  if (latest.status !== "completed")
    return [UNKNOWN, `${name} がまだ終わっていません`];
  if (latest.conclusion === "success")
    return [CLEAR, `${name} が成功（${latest.html_url ?? ""}）`];
  return [
    FAILED,
    `${name} が ${latest.conclusion}（${latest.html_url ?? ""}）`,
  ];
}

/**
 * 依存の脆弱性。リリースPRの check の「依存の脆弱性を確かめる」の段（pnpm audit --audit-level=high）の結果で決める
 * リリース候補の依存をここで動かすと、リリース候補のコードを権限のある実行で動かすことになるため、check の結果を読む
 */
export const auditStepName = "依存の脆弱性を確かめる";

export function auditResult(job) {
  const step = job?.steps?.find((s) => s.name === auditStepName);
  if (!step)
    return [UNKNOWN, `check に「${auditStepName}」の段が無いか、読めません`];
  if (step.status !== "completed")
    return [UNKNOWN, `「${auditStepName}」がまだ終わっていません`];
  if (step.conclusion === "success")
    return [CLEAR, "check の pnpm audit --audit-level=high で high 以上が0件"];
  return [FAILED, `check の「${auditStepName}」が ${step.conclusion}`];
}

/** package.json、リリースノート、リリース情報のページの版と、機能の名前が合うか */
export function versionResult({ packageJson, notes, page }) {
  const { version } = JSON.parse(packageJson);
  const found = [versionInReleaseNotes(notes), versionInPage(page)];
  const { missingInPage, missingInNotes } = compareFeatures(
    featuresInReleaseNotes(notes),
    featuresInPage(page),
  );
  const problems = [
    ...found
      .filter((v) => v !== version)
      .map((v) => `版が ${v ?? "無い"} の文書がある`),
    ...missingInPage.map((n) => `「${n}」がリリース情報のページに無い`),
    ...missingInNotes.map((n) => `「${n}」がリリースノートに無い`),
  ];
  if (problems.length > 0) return [FAILED, problems.join("。")];
  return [
    CLEAR,
    `package.json、リリースノート、リリース情報のページが版 ${version} で、機能の名前も合う`,
  ];
}

/** 保存の形の版（schemaVersion）を取り出す */
export function schemaVersionOf(source) {
  const m = /export const schemaVersion = (\d+);/.exec(source ?? "");
  return m ? Number(m[1]) : undefined;
}

export function schemaResult(previous, current) {
  const before = schemaVersionOf(previous);
  const after = schemaVersionOf(current);
  if (before === undefined || after === undefined)
    return [UNKNOWN, "保存の形の版を読めません"];
  if (before === after) return [CLEAR, `保存の形の版は前の版と同じ ${after}`];
  return [
    UNKNOWN,
    `保存の形の版が ${before} から ${after} に変わった。前の版のデータの移し替えの試験を、判断書で確かめる`,
  ];
}

/**
 * 受け入れ基準のテスト。テストの名前に番号が無い基準を未達にする
 * テストが無くてよいのは、除外の一覧（exempt）に理由を書いた基準だけ。まだ作っていない機能の基準も、そこに書く
 * 要件の一覧の範囲では決めない。作って公開した後も「年末」や「候補」のままの要件があり、テストが消えても気づけないため
 */
export function acceptanceResult({
  criteriaText,
  matrixText,
  tested,
  exemptions = exempt,
}) {
  const notInMatrix = missingCriteria(criteriaText, matrixText);
  const untested = allCriteria(criteriaText).filter(
    (ac) => !tested.has(ac) && !exemptions.has(ac),
  );
  const problems = [
    ...(notInMatrix.length > 0
      ? [`対応表に載らない基準：${notInMatrix.join("、")}`]
      : []),
    ...(untested.length > 0
      ? [`テストが無く、除外の理由も無い基準：${untested.join("、")}`]
      : []),
  ];
  if (problems.length > 0) return [FAILED, problems.join("。")];
  return [
    CLEAR,
    "受け入れ基準には、除外の理由を書いたもののほかはすべてテストがあり、対応表に載っている",
  ];
}

/** 版に入るPRごとの「PRの記録」の結果をまとめる。results は [PRの番号, 合否, 根拠] */
export function pullsResult(results) {
  if (results.length === 0) return [UNKNOWN, "版に入るPRを数えられません"];
  const failed = results.filter(([, s]) => s === FAILED).map(([n]) => `#${n}`);
  const unknown = results
    .filter(([, s]) => s === UNKNOWN)
    .map(([n]) => `#${n}`);
  if (failed.length > 0)
    return [FAILED, `PRの記録が成功していない：${failed.join("、")}`];
  if (unknown.length > 0)
    return [UNKNOWN, `PRの記録が無いか終わっていない：${unknown.join("、")}`];
  return [
    CLEAR,
    `入る ${results.length} 件のPRすべてで、PRの記録（別のセッションの「問題なし」を含む）が成功`,
  ];
}

/** 監査の記録のうち、対象の版がリリース候補の先頭のものを選ぶ。files は [名前, 中身] */
export function auditFor(files, headSha) {
  const short = headSha.slice(0, 7);
  return files
    .filter(([, text]) => new RegExp(`^- 対象の版：${short}`, "m").test(text))
    .sort(([a], [b]) => b.localeCompare(a))[0];
}

/** 監査の記録の表の結果を数える。prefix は L- か SEC- */
export function auditRows(text, prefix) {
  return [
    ...text.matchAll(
      new RegExp(`^\\| (${prefix}\\d{2}) \\| ([^|]+?) \\|`, "gm"),
    ),
  ].map((m) => [m[1], m[2].trim()]);
}

export function complianceResult(file) {
  if (!file)
    return [UNKNOWN, "この候補の先頭を対象にした準拠の確認の記録が無い"];
  const rows = auditRows(file[1], "L-");
  const bad = rows.filter(([, r]) => r === "満たさない").map(([id]) => id);
  if (bad.length > 0)
    return [FAILED, `満たさない行：${bad.join("、")}（${file[0]}）`];
  return [CLEAR, `満たさない行が0件（${file[0]}、${rows.length}行）`];
}

/** セキュリティのチェックリストの項目の番号 */
export const securityItems = (checklist) =>
  auditRows(checklist, "SEC-").map(([id]) => id);

/**
 * セキュリティは、追加のトークンなしで確かめられる項目をすべて満たした時だけクリアにする
 * secret scanning と push protection は SEC-08 の範囲の外で、記録の SEC-08 の行に名前が残る（オーナーの指示、2026-12-24 23:34）
 */
export function securityResult(file, expected = []) {
  if (!file)
    return [
      UNKNOWN,
      "この候補の先頭を対象にしたセキュリティの確認の記録が無い",
    ];
  const rows = auditRows(file[1], "SEC-");
  if (rows.length === 0) return [UNKNOWN, `項目の表を読めない（${file[0]}）`];
  const of = (r) => rows.filter(([, x]) => x === r).map(([id]) => id);
  // 表に無い項目を、満たしたことにしない
  const listed = new Set(rows.map(([id]) => id));
  const absent = expected.filter((id) => !listed.has(id));
  if (of("満たさない").length > 0)
    return [
      FAILED,
      `満たさない項目：${of("満たさない").join("、")}（${file[0]}）`,
    ];
  if (absent.length > 0)
    return [UNKNOWN, `確認の表に無い項目：${absent.join("、")}（${file[0]}）`];
  const rest = rows.filter(([, r]) => r !== "満たす").map(([id]) => id);
  if (rest.length > 0)
    return [UNKNOWN, `確かめられない項目：${rest.join("、")}（${file[0]}）`];
  return [CLEAR, `${rows.length}項目すべて満たす（${file[0]}）`];
}

/** リリースPRのレビュー。先頭のコミットを見た、作ったのと別のセッションの最新のレビューの記録で決める */
export function reviewResult(reviews, { headSha, author }) {
  const records = reviews
    .filter(isTrustedReview)
    .filter((r) => r.body?.startsWith("## レビューの記録"))
    .map((r) => ({
      sha: r.body.match(/^- 見たコミット：\s*([0-9a-f]{7,40})/m)?.[1],
      session: r.body.match(/^- レビューしたセッション：\s*(\S+)/m)?.[1],
      result: r.body.match(/^- 結果：\s*(.+)$/m)?.[1]?.trim(),
    }))
    .filter((r) => r.sha && headSha.startsWith(r.sha) && r.session !== author);
  const latest = records.at(-1);
  if (!latest)
    return [
      UNKNOWN,
      "先頭のコミットを見た、別のセッションのレビューの記録が無い",
    ];
  if (latest.result === "問題なし")
    return [
      CLEAR,
      `${latest.session} のレビューが「問題なし」（${latest.sha}）`,
    ];
  return [FAILED, `${latest.session} のレビューが「${latest.result}」`];
}

/**
 * セッションの識別子の、比べる所だけ。session_ と cse_ の頭や、リンクの形が違っても、同じ会話を同じと見る
 * session_ か cse_ に続く24字だけを識別子と認める。途中で切れたもの、別の形、2つ書いたものは undefined。分からないものを「違う」と見なさない
 */
export const sessionKey = (session) => {
  const parts = (session ?? "").split(/(?:session|cse)_/);
  return parts.length === 2
    ? parts[1].match(/^([0-9A-Za-z]{24})(?![0-9A-Za-z_-])/)?.[1]
    : undefined;
};

/** レビューの役が項目ごとに書く、機械で決まらない項目 */
export const judgedByReviewer = criteria.filter((c) => c.how === "AI");

/**
 * 「公開の判定」のつもりで書かれたレビューか。形が違っても拾い、読めない時は止める
 * 見出しか、書き出しか、「結果：公開…」の行で見る。ふつうのレビューの記録が、文の中で判定に触れただけなら拾わない
 */
const looksLikeVerdict = (body) =>
  /^\s*#+\s*公開の判定|^[\s*>-]*結果\s*[：:]\s*公開/m.test(body ?? "") ||
  /^[\s*>-]*公開の判定/.test(body ?? "");

const verdictHeading = "## 公開の判定";
/** 判定の記録に必ず1行ずつ要る欄 */
const verdictFields = [
  "役割",
  "レビューしたセッション",
  "見たコミット",
  ...judgedByReviewer.map((c) => `${c.no} ${c.name}`),
  "結果",
];

/**
 * リリースPRのレビューから、最新の「公開の判定」を1件だけ読む
 * 先に最新の1件に決めてから形を見る。後から出た「公開しない」の書き方が崩れていても、前の「公開してよい」に戻らない
 * 決まった形で読めないものは problem に理由を入れて返す。公開の判定が1件も無い時は undefined
 */
export function verdictRecord(reviews, headSha) {
  const latest = reviews
    .filter((r) => trustedAssociations.has(r.author_association))
    .filter((r) => looksLikeVerdict(r.body))
    .sort((a, b) =>
      String(a.submitted_at ?? "").localeCompare(String(b.submitted_at ?? "")),
    )
    .at(-1);
  if (!latest) return undefined;
  if (latest.state === "DISMISSED")
    return { problem: "最新の「公開の判定」が取り消されている" };
  const lines = latest.body.split(/\r?\n/);
  if (lines[0] !== verdictHeading)
    return {
      problem: `最新の「公開の判定」の1行目が「${verdictHeading}」でない`,
    };
  const values = (name) =>
    lines
      .filter((line) => line.startsWith(`- ${name}：`))
      .map((line) => line.slice(`- ${name}：`.length).trim());
  const wrong = verdictFields.filter((name) => values(name).length !== 1);
  if (wrong.length > 0)
    return {
      problem: `最新の「公開の判定」に、1行ずつ要る欄が無いか2つある：${wrong.join("、")}`,
    };
  if (values("役割")[0] !== "レビュー")
    return { problem: "最新の「公開の判定」の役割がレビューでない" };
  const sha = values("見たコミット")[0].match(
    /^`?([0-9a-f]{7,40})`?(?:（.*)?$/,
  )?.[1];
  if (!sha || !headSha.startsWith(sha))
    return { problem: "最新の「公開の判定」が、先頭のコミットを見ていない" };
  return {
    session: values("レビューしたセッション")[0],
    result: values("結果")[0],
    // 「クリア」の後は、行の終わりか、根拠の「（」だけを認める。「クリアでない」を数えない
    clears: ({ no, name }) => {
      const found = values(`${no} ${name}`);
      return found.length === 1 && /^クリア(?:（.*)?$/.test(found[0]);
    },
  };
}

/** 判断書の「公開の後の結果」に、公開の判定の照らし合わせが「合った」とあるか */
export const verdictWasChecked = (decision) =>
  /^\| 公開の判定の照らし合わせ \| 合った(?:（[^|]*）)? *\| [^|\s][^|]*\|/m.test(
    decision ?? "",
  );

/**
 * オーナーがリリースPRを止めているか、先頭のコミットを承認しているか
 * 取り消されたもの（DISMISSED）は、取り消す前の状態と、取り消した人を dismissals（PRの出来事の記録）で見る
 * - 変更の求めは、オーナー自身が取り消した時だけ消える。書き込みの権限があれば他の人のレビューを取り消せるため、AIが取り消しても止まったままにする
 * - 承認は、push で取り消されるのがふつうなので、取り消した人を問わず、承認でなくなる
 * - 記録が見つからない時は、変更の求めが消えていないと見る
 */
export function ownerStand(reviews, { owner, headSha, dismissals = [] }) {
  const decisions = reviews
    .filter((r) => r.user?.login === owner)
    .flatMap((r) => {
      if (r.state !== "DISMISSED")
        return ["APPROVED", "CHANGES_REQUESTED"].includes(r.state)
          ? [{ state: r.state, commit: r.commit_id }]
          : [];
      const event = dismissals.find((d) => d.reviewId === r.id);
      if (event?.state === "approved") return [{ state: "SUPERSEDED" }];
      return event?.state === "changes_requested" && event.actor === owner
        ? []
        : [{ state: "CHANGES_REQUESTED" }];
    });
  const last = decisions.at(-1);
  if (last?.state === "CHANGES_REQUESTED") return "stopped";
  return last?.state === "APPROVED" && last.commit === headSha
    ? "approved"
    : "none";
}

/**
 * 公開してよいか。足りないことを返し、空の時だけ公開してよい（docs/references/0054-release-by-criteria.md）
 * - オーナーが変更を求めていれば止め、先頭のコミットを承認していれば、足りない項目があっても通す
 * - 機械の項目がすべてクリア（確かめられないはクリアに数えない）。保存の形が変わった時の6だけは、レビューの役の「6 保存の形：クリア」で補える
 * - 先頭のコミットを見た「公開の判定」があり、残りの項目がクリアで、結果が「公開してよい」
 * - 判定したセッションが、リリースPRと版に入るPRの作ったセッションのどれとも違う。作ったセッションの分からないPRがあれば止める
 * - 前の版も判定だけで公開したなら、その照らし合わせが「合った」と判断書にある
 */
export function verdictProblems({
  results,
  reviews,
  headSha,
  authors,
  owner,
  dismissals = [],
  strayCommits = [],
  schemaChanged = false,
  previousChecked = true,
}) {
  const stand = ownerStand(reviews, { owner, headSha, dismissals });
  if (stand === "stopped") return ["オーナーが変更を求めている"];
  if (stand === "approved") return [];

  const record = verdictRecord(reviews, headSha);
  const readable = record && !record.problem ? record : undefined;
  const covered = (c) =>
    c.no === 6 && schemaChanged && (readable?.clears(c) ?? false);
  const problems = criteria
    .filter(
      (c) => c.how === "機械" && results[c.no]?.[0] !== CLEAR && !covered(c),
    )
    .map((c) => `${c.no} ${c.name}：${results[c.no]?.[0] ?? UNKNOWN}`);
  const unknownAuthors = authors.filter(([, session]) => !sessionKey(session));
  if (unknownAuthors.length > 0)
    problems.push(
      `作ったセッションの分からないPR：${unknownAuthors.map(([n]) => `#${n}`).join("、")}`,
    );
  if (!previousChecked)
    problems.push("前の版の公開の判定の照らし合わせが、判断書に無い");
  if (strayCommits.length > 0)
    problems.push(
      `main に無い変更が、リリース候補に直接入っている：${strayCommits.join("、")}`,
    );
  if (!readable)
    return [...problems, record?.problem ?? "「公開の判定」の記録が無い"];
  for (const item of judgedByReviewer)
    if (!record.clears(item))
      problems.push(`${item.no} ${item.name}：判定の記録がクリアでない`);
  if (record.result !== "公開してよい")
    problems.push(`公開の判定の結果が「${record.result ?? "無し"}」`);
  const judge = sessionKey(record.session);
  const own = authors.filter(([, session]) => sessionKey(session) === judge);
  if (!judge) problems.push("判定したセッションの識別子を読めない");
  else if (own.length > 0)
    problems.push(
      `判定したセッションが、${own.map(([n]) => `#${n}`).join("、")} を作ったセッションと同じ`,
    );
  return problems;
}

/**
 * リリース候補に直接入った、main に無い変更。PRを通らず、作ったセッションもレビューも見られないため止める
 * main から写したコミット（cherry-pick）と、中身がどちらかの親と同じマージ（前の版の release の取り込み）は数えない
 */
export function strayCommitsOf(git) {
  const list = (args) => git(args).split("\n").filter(Boolean);
  const known = ["--not", "origin/main", "origin/release"];
  const copied = list([
    "rev-list",
    "--no-merges",
    "--cherry-pick",
    "--right-only",
    "origin/main...HEAD",
    "--not",
    "origin/release",
  ]);
  const tree = (commit) => git(["rev-parse", `${commit}^{tree}`]).trim();
  const mixed = list(["rev-list", "--merges", "HEAD", ...known]).filter(
    (merge) =>
      !list(["rev-parse", `${merge}^@`]).some(
        (parent) => tree(parent) === tree(merge),
      ),
  );
  return [...copied, ...mixed].map((commit) => commit.slice(0, 7));
}

/** 結果を判断書に貼れる表にする */
/**
 * レビューの役の「公開の判定」の結果を、基準ごとの結果に入れる。オーナーへの報告で、14項目のすべてがクリアか未達かで読めるようにする
 * 記録が無いか読めない間は入れない。機械の結果を上書きするのは、レビューの役が見て決める「保存の形」が変わった時だけ
 */
export function withVerdict(results, record, { schemaChanged = false } = {}) {
  if (!record || record.problem) return results;
  const from = "レビューの役の「公開の判定」の記録";
  const judged = Object.fromEntries(
    judgedByReviewer.map((c) => [
      c.no,
      [record.clears(c) ? CLEAR : FAILED, from],
    ]),
  );
  const schema = criteria.find((c) => c.no === 6);
  if (schemaChanged && results[6]?.[0] !== CLEAR && record.clears(schema))
    judged[6] = [CLEAR, `${results[6]?.[1] ?? ""}。${from}`];
  return { ...results, ...judged };
}

export function report({ version, pr, headSha, results }) {
  const lines = [
    `## 公開の基準の確かめ（版 ${version}、リリースPR #${pr}、先頭 ${headSha.slice(0, 7)}）`,
    "",
    "| 番号 | 基準 | 結果 | 根拠 |",
    "| --- | --- | --- | --- |",
  ];
  for (const c of criteria) {
    const [status, evidence] = results[c.no] ?? [
      BY_AI,
      "判断書でAIが根拠と一緒に書く",
    ];
    lines.push(
      `| ${c.no} | ${c.name} | ${status} | ${evidence.replaceAll("|", "／")} |`,
    );
  }
  const machine = criteria.filter((c) => c.how === "機械");
  const cleared = machine.filter((c) => results[c.no]?.[0] === CLEAR).length;
  lines.push(
    "",
    `機械で判定した${machine.length}項目中${cleared}項目クリア。11、12、14 は、レビューの役の「公開の判定」の記録で決める。`,
  );
  return lines.join("\n");
}

function main() {
  const args = process.argv.slice(2);
  const arg = (name) => {
    const i = args.indexOf(name);
    return i === -1 ? undefined : args[i + 1];
  };
  const pr = arg("--pr");
  if (!/^\d+$/.test(pr ?? "")) {
    console.error(
      "使い方：node scripts/release-criteria.mjs --pr <リリースPRの番号> [--rc <場所>]",
    );
    process.exit(2);
  }
  const rc = resolve(arg("--rc") ?? ".");
  const repo = process.env.GITHUB_REPOSITORY ?? "goataka/kynt-ai";
  const run = (cmd, cmdArgs, cwd) =>
    execFileSync(cmd, cmdArgs, {
      encoding: "utf8",
      maxBuffer: execMaxBuffer,
      cwd,
    });
  const gh = (path) => JSON.parse(run("gh", ["api", path]));
  // 100件を超えても、後から出たレビューを見落とさない
  const ghPages = (path) => {
    const all = [];
    for (let page = 1; ; page += 1) {
      const items = gh(`${path}?per_page=100&page=${page}`);
      all.push(...items);
      if (items.length < 100) return all;
    }
  };
  const rcFile = (path) => readFileSync(join(rc, path), "utf8");

  const pull = gh(`repos/${repo}/pulls/${pr}`);
  const headSha = pull.head.sha;
  const runs = gh(
    `repos/${repo}/commits/${headSha}/check-runs?per_page=100`,
  ).check_runs;
  const results = {
    1: checkRunResult(runs, "check"),
    2: checkRunResult(runs, "e2e"),
    3: checkRunResult(runs, "gitleaks"),
  };
  const checkRun = latestRun(runs, "check");
  results[4] = auditResult(
    checkRun ? gh(`repos/${repo}/actions/jobs/${checkRun.id}`) : undefined,
  );
  const packageJson = rcFile("package.json");
  results[5] = versionResult({
    packageJson,
    notes: rcFile("docs/release-notes.md"),
    page: rcFile("public/about/releases/index.html"),
  });

  let previous;
  let schemaChanged = false;
  try {
    previous = run("git", ["rev-parse", "origin/release^2"], rc).trim();
    const before = run(
      "git",
      ["show", "origin/release:src/data/migrations.ts"],
      rc,
    );
    const after = rcFile("src/data/migrations.ts");
    results[6] = schemaResult(before, after);
    const versions = [before, after].map(schemaVersionOf);
    schemaChanged =
      !versions.includes(undefined) && versions[0] !== versions[1];
  } catch {
    results[6] = [UNKNOWN, "前の版（origin/release）を読めません"];
  }

  const here = process.cwd();
  process.chdir(rc);
  const tested = testedCriteria();
  process.chdir(here);
  results[7] = acceptanceResult({
    criteriaText: rcFile("docs/requirements/acceptance-criteria.md"),
    matrixText: rcFile("docs/compliance/legal-matrix.md"),
    tested,
  });

  // 版に入るPRの、作ったセッション。[番号, セッション]
  const authors = [[Number(pr), authorSession(pull.body ?? "")]];
  if (previous) {
    const numbers = prNumbers(
      run(
        "git",
        ["log", "--first-parent", "--format=%s", `${previous}..${headSha}`],
        rc,
      ),
    );
    results[8] = pullsResult(
      numbers.map((n) => {
        const included = gh(`repos/${repo}/pulls/${n}`);
        authors.push([n, authorSession(included.body ?? "")]);
        const sha = included.head.sha;
        const [status, evidence] = checkRunResult(
          gh(`repos/${repo}/commits/${sha}/check-runs?per_page=100`).check_runs,
          "PRの記録",
        );
        return [n, status, evidence];
      }),
    );
  } else {
    results[8] = [UNKNOWN, "前の版を読めないので、入るPRを数えられません"];
  }

  const audits = (dir) =>
    readdirSync(dir)
      .filter((f) => /^\d{4}-\d{2}-\d{2}.*\.md$/.test(f))
      .map((f) => [f, readFileSync(join(dir, f), "utf8")]);
  results[9] = complianceResult(
    auditFor(audits("docs/compliance/audits"), headSha),
  );
  results[10] = securityResult(
    auditFor(audits("docs/security/audits"), headSha),
    securityItems(readFileSync("docs/security/checklist.md", "utf8")),
  );
  const reviews = ghPages(`repos/${repo}/pulls/${pr}/reviews`);
  results[13] = reviewResult(reviews, { headSha, author: authors[0][1] });

  const owner = repo.split("/")[0];
  const dismissals = ghPages(`repos/${repo}/issues/${pr}/events`)
    .filter((e) => e.event === "review_dismissed")
    .map((e) => ({
      reviewId: e.dismissed_review?.review_id,
      state: e.dismissed_review?.state,
      actor: e.actor?.login,
    }));
  const strayCommits = strayCommitsOf((args) => run("git", args, rc));
  // 前の版。オーナーが Approve した版は、照らし合わせが要らない。読めない時は、確かめていないとする
  const previousVersionChecked = () => {
    try {
      const release = run("git", ["rev-parse", "origin/release"], rc).trim();
      const releasePulls = gh(`repos/${repo}/commits/${release}/pulls`).filter(
        (p) => p.base.ref === "release" && p.merged_at,
      );
      if (releasePulls.length === 0) return false;
      const approved = releasePulls.some(
        ({ number, head }) =>
          ownerStand(ghPages(`repos/${repo}/pulls/${number}/reviews`), {
            owner,
            headSha: head.sha,
          }) === "approved",
      );
      if (approved) return true;
      const { version } = JSON.parse(
        run("git", ["show", "origin/release:package.json"], rc),
      );
      return verdictWasChecked(
        readFileSync(`docs/release-decision/${version}.md`, "utf8"),
      );
    } catch {
      return false;
    }
  };
  const problems = verdictProblems({
    results,
    reviews,
    headSha,
    authors,
    owner,
    dismissals,
    strayCommits,
    schemaChanged,
    previousChecked: previousVersionChecked(),
  });
  if (arg("--verdict"))
    writeFileSync(
      arg("--verdict"),
      JSON.stringify({ sha: headSha, ok: problems.length === 0, problems }),
    );

  console.log(
    report({
      version: JSON.parse(packageJson).version,
      pr,
      headSha,
      results: withVerdict(results, verdictRecord(reviews, headSha), {
        schemaChanged,
      }),
    }),
  );
  console.log(
    problems.length === 0
      ? "\n公開の判定：公開してよい"
      : `\n公開の判定：まだ公開しない\n${problems.map((p) => `- ${p}`).join("\n")}`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
