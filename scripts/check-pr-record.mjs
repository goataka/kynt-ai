// PRの本文の「手順の記録」と、作成とは別のセッションのレビューの記録を確かめる
// 使い方（GitHub Actions）：PR_NUMBER と GITHUB_REPOSITORY を入れて node scripts/check-pr-record.mjs
// 決まりは docs/process.md の「変更の種類ごとに必ず通す手順」と「レビューの分離」
// 根拠：オーナーの指示（2026-12-15 20:01）「対応漏れが発生しないよう開発プロセスを定義して、各対応毎に実行されたか記録を残すようにしてください。それをレビューする人は別の役割として定義して、不正が行われないようにしてください。」
import { isRecordOnlyChangeFile, kindOfChangeFile } from "./changes.mjs";
import { execFileSync } from "node:child_process";
import { execMaxBuffer } from "./exec-buffer.mjs";
import { fileURLToPath } from "node:url";

export const kinds = [
  "機能",
  "不具合",
  "文書",
  "設定",
  "依存",
  "記録",
  "承認",
  "リリース",
];

/** 種類ごとに要る手順。docs/process.md の表と同じにする */
export const requiredSteps = {
  機能: ["S1", "S2", "S3", "S4", "S5", "S6", "S7", "S10"],
  不具合: ["S1", "S2", "S3", "S4", "S5", "S6", "S7", "S10", "S12"],
  文書: ["S5", "S6", "S7", "S10"],
  設定: ["S2", "S6", "S7", "S8", "S10"],
  依存: ["S2", "S6", "S7", "S10"],
  記録: ["S6", "S7"],
  承認: ["S6", "S9"],
  リリース: ["S6", "S10", "S11"],
};

/** レビューのやり直しを求めない、記録だけのファイル */
export const recordOnlyFiles = [
  "docs/records/work-log.md",
  "docs/records/usage-log.md",
];

/** 記録だけのファイルか。PRごとの作業記録と使用量の記録の追記（docs/changes/）も入る */
export const isRecordOnlyFile = (f) =>
  recordOnlyFiles.includes(f) || isRecordOnlyChangeFile(f);

/** 作業記録と使用量の記録の両方に行を足したか。元のファイルか、PRごとの追記のどちらでもよい（D-021） */
export function missingRecordFiles(prFiles) {
  return [
    ["docs/records/work-log.md", "work-log"],
    ["docs/records/usage-log.md", "usage-log"],
  ]
    .filter(
      ([file, kind]) =>
        !prFiles.includes(file) &&
        !prFiles.some((f) => kindOfChangeFile(f) === kind),
    )
    .map(([file]) => file);
}

const section = (body, title) => {
  const parts = body.split(/^## /m);
  const found = parts.find(
    (p) => p.startsWith(`${title}\n`) || p.startsWith(`${title}\r\n`),
  );
  return found ? found.slice(title.length) : "";
};

export function chosenKinds(body) {
  const text = section(body, "変更の種類");
  return kinds.filter((k) =>
    new RegExp(`^- \\[[xX]\\] ${k}(\\s|：|$)`, "m").test(text),
  );
}

/** 手順の記録の行。印と根拠 */
export function stepLines(body) {
  const steps = new Map();
  for (const line of section(body, "手順の記録").split(/\r?\n/)) {
    const m = line.match(/^- \[([ xX])\] (S\d+)\s[^：]*：(.*)$/);
    if (m) steps.set(m[2], { checked: m[1] !== " ", evidence: m[3].trim() });
  }
  return steps;
}

export const authorSession = (body) =>
  body.match(/^作ったセッション：\s*(\S+)/m)?.[1];

/** 変えると確かめが緩むおそれのあるファイル。変えたPRは、レビューの記録に「確かめの変更」を求める */
export const checkSetupFiles = [
  /^\.github\/workflows\//,
  /^\.github\/rulesets\//,
  /^\.github\/CODEOWNERS$/,
  /^scripts\/check-pr-record\.mjs$/,
  // マージの条件を持つ道具（pnpm run pr:land）
  /^scripts\/pr\.mjs$/,
  // 公開の判定（release-criteria）と、それが読み込むもの、基準10の記録を作るもの（記録 0054）
  /^scripts\/(release-criteria|release-prs|check-release-info|check-ac-matrix|check-compliance-tests|check-limits|exec-buffer|check-head-checks|changes|check-security|security-audit-report)\.mjs$/,
];

/** レビューのコメントから、レビューの記録を読む */
export function parseReview(text) {
  if (!/^## レビューの記録/m.test(text ?? "")) return undefined;
  const field = (name) =>
    text.match(new RegExp(`^- ${name}：\\s*(.+)$`, "m"))?.[1].trim();
  return {
    role: field("役割"),
    session: field("レビューしたセッション"),
    commit: field("見たコミット"),
    result: field("結果"),
    checkSetup: field("確かめの変更"),
    startReportMiss: field("着手の報告の漏れ"),
  };
}

const placeholder = /^(|…|\.\.\.|（[^）]*を書く）)$/;

/**
 * 選んだ種類が、PRの先と変えたファイルに合うかを確かめる
 * 手順の少ない種類を選んで、要る手順やレビューを逃れられないようにする
 */
export function kindMismatches({ chosen, prFiles, baseRef }) {
  const found = [];
  const isRelease = baseRef === "release";
  if (isRelease && !chosen.includes("リリース"))
    found.push("先が release のPRは、変更の種類に「リリース」を選びます");
  if (!isRelease && chosen.includes("リリース"))
    found.push("「リリース」は、先が release のPRだけが選べます");
  if (chosen.includes("記録") && !prFiles.every(isRecordOnlyFile))
    found.push(
      `「記録」は、変えたファイルが ${recordOnlyFiles.join("、")} だけの時だけ選べます`,
    );
  if (
    chosen.includes("承認") &&
    !prFiles.every((f) => f.startsWith("docs/records/decisions/"))
  )
    found.push(
      "「承認」は、変えたファイルが docs/records/decisions/ だけの時だけ選べます",
    );
  return found;
}

/**
 * パッチの中身を、ハンクの順のまま返す。@@ の行は、位置の番号を除いた関数の名前の部分だけを残す
 * 足した行と消した行だけでなく文脈の行も比べるので、変更を別の場所へ動かすと同じでなくなる
 */
export function hunkLinesOf(patch) {
  return patch
    .split("\n")
    .map((line) =>
      line.startsWith("@@") ? line.replace(/^@@ [^@]*@@/, "@@") : line,
    );
}

/** 2つのパッチの中身が、位置の番号のほかは同じか。どちらかが無い時（大きなファイルなど）は同じとみなさない */
export function sameChangedLines(before, after) {
  if (before === undefined || after === undefined) return false;
  const a = hunkLinesOf(before);
  const b = hunkLinesOf(after);
  return a.length === b.length && a.every((line, i) => line === b[i]);
}

/**
 * 欠けているものを返す。空なら通る
 * filesSince(commit)：見たコミットから今までに変わったファイル
 * sameOwnChange(commit, file)：そのファイルの、このPRの変更（パッチの中身を、位置の番号のほかは順のまま）が、見たコミットの時と今とで同じか。
 * main を取り込んだだけで、PRの変更そのものが変わらないファイルは、もう一度のレビューを求めない（docs/process.md の機械の確かめ）
 */
/** 日本時間の 年-月-日 と 時:分 */
function japanTime(iso) {
  const shifted = new Date(new Date(iso).getTime() + 9 * 3600000).toISOString();
  return { date: shifted.slice(0, 10), time: shifted.slice(11, 16) };
}

/**
 * S3 の根拠に書いた試験のファイルのうち、このPRで変えていないもの。
 * 「試験を足した」と書いたのに入れ忘れた記録を見つける（D-076）。前からある試験を名前で挙げるだけの時は、根拠にファイルの名前を書かない
 */
export function unchangedTestFiles(evidence, prFiles) {
  const named = [
    ...evidence.matchAll(
      /(?:src|e2e|scripts|tests?)\/[\w./-]*?\.(?:test|spec)\.[cm]?[jt]sx?/g,
    ),
  ].map((m) => m[0]);
  return [...new Set(named)].filter((f) => !prFiles.includes(f));
}

/**
 * 着手の報告（S13）の根拠を確かめる。オーナーの指摘（2026-12-24 19:27）
 * 要るPRでは対象外にできない（#502 のレビュー。「対象外」と書けば通る抜け道を塞ぐ）。
 * 報告した時刻（日本時間の 時:分、日付は省ける）が、PRの最初のコミットより後なら、作り終えてからの報告として落とす
 * 報告を忘れた時は「漏れ：」で始め、遅れて報告した時刻、理由、気づいた時刻、再発防止、マネージャーの判断で例外とすることを書く。
 * 漏れは、レビュー役がレビューの記録に「- 着手の報告の漏れ：確かめた」と書いた時だけ通す（problems）。漏れの件数は監査で数える
 */
export const startReportMissPattern = /^漏れ：/;

/** 着手の知らせのワークフロー。届いた時刻は GitHub が付けるので、本人の申告より強い記録になる */
export const startWorkflowPath = ".github/workflows/notice.yml";

/** Slack に送れた時だけ動く手順の名前。設定が無くて送らなかった実行も成功になるので、実行の結果では見分けられない */
export const sentStepName = "Slack に届いた";

/** 実行の仕事の一覧から、Slack に届いた時刻。届いていなければ undefined。やり直した実行では、最後の回の時刻になる */
export const sentAtOf = (jobs) =>
  jobs
    .flatMap((job) => job.steps ?? [])
    .find((s) => s.name === sentStepName && s.conclusion === "success")
    ?.completed_at;

/** S13 の根拠に書いた、着手の知らせの実行の番号 */
export const startRunIds = (evidence) =>
  [...evidence.matchAll(/\/actions\/runs\/(\d+)/g)].map((m) => m[1]);

/**
 * 着手の知らせの実行で確かめる。知らせのワークフローが main の上で手動で動き、最初のコミットより前に Slack に届いたこと
 * run は GitHub の実行に、届いた時刻（sentAt）を足したもの。読めない時は undefined
 */
export function startRunProblem(run, { id, firstCommitAt }) {
  if (!run) return `S13：着手の知らせの実行 ${id} を読めません`;
  if (
    run.path !== startWorkflowPath ||
    run.event !== "workflow_dispatch" ||
    run.head_branch !== "main"
  )
    return `S13：実行 ${id} は、着手の知らせではありません`;
  if (run.conclusion !== "success")
    return `S13：着手の知らせの実行 ${id} が ${run.conclusion ?? run.status} です。届いていないかもしれません`;
  if (!run.sentAt)
    return `S13：着手の知らせの実行 ${id} は、Slack に届いていません（設定が無い時は送らない）。スレッドに報告した時刻を書きます`;
  if (firstCommitAt && Date.parse(run.sentAt) > Date.parse(firstCommitAt)) {
    const started = japanTime(run.sentAt);
    const first = japanTime(firstCommitAt);
    return `S13：着手の知らせ（${started.date} ${started.time}）が、最初のコミット（${first.date} ${first.time}）より後です。着手する時に知らせます`;
  }
}

export function startReportProblem(evidence, { firstCommitAt, startRunOf }) {
  if (/^対象外/.test(evidence)) {
    return "S13：着手の報告は対象外にできません。忘れた時は「漏れ：」で始めて、遅れて報告した時刻、理由、気づいた時刻、再発防止、マネージャーの判断で例外とすることを書きます";
  }
  if (startReportMissPattern.test(evidence)) {
    const lacking = [
      ["理由", "理由"],
      ["気づ", "気づいた時刻"],
      ["再発防止", "再発防止"],
      ["例外", "例外とすること"],
    ]
      .filter(([word]) => !evidence.includes(word))
      .map(([, label]) => label);
    if (!/\d{1,2}:\d{2}/.test(evidence)) lacking.unshift("遅れて報告した時刻");
    return lacking.length > 0
      ? `S13：着手の報告の漏れに、${lacking.join("、")}が書いてありません`
      : undefined;
  }
  // 知らせの実行が書いてあれば、書いた時刻でなく、実行の記録で確かめる。まとめたPRでは、いちばん早いものが最初のコミットより前であればよい
  const [runId, ...rest] = startRunIds(evidence);
  if (runId) {
    // 本文を出す前の手元の確かめでは、実行は見ない。GitHub の上の確かめが必ず見る
    if (!startRunOf) return undefined;
    const found = [runId, ...rest].map((id, i) =>
      startRunProblem(startRunOf(id), {
        id,
        firstCommitAt: i === 0 ? firstCommitAt : undefined,
      }),
    );
    return found.find(Boolean);
  }
  const time = evidence.match(/(\d{1,2}):(\d{2})/);
  if (!time) {
    return "S13：着手の報告をした時刻（日本時間の 時:分）が書いてありません";
  }
  if (!firstCommitAt) return undefined;
  const first = japanTime(firstCommitAt);
  const date = evidence.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? first.date;
  const reported = `${date} ${time[1].padStart(2, "0")}:${time[2]}`;
  const committed = `${first.date} ${first.time}`;
  return reported > committed
    ? `S13：着手の報告（${reported}）が、最初のコミット（${committed}）より後です。着手する時に報告します`
    : undefined;
}

export function problems({
  body,
  reviews,
  prFiles,
  filesSince,
  sameOwnChange = () => false,
  baseRef = "main",
  firstCommitAt,
  startRunOf,
}) {
  const found = [];
  const chosen = chosenKinds(body);
  if (chosen.length === 0) {
    return ["変更の種類が選ばれていません（PRの本文の「変更の種類」）"];
  }
  found.push(...kindMismatches({ chosen, prFiles, baseRef }));
  // 機能と不具合のほか、画面（src/）や紹介サイト（public/）を変えるPRは、着手の報告（S13）が要る。オーナーの指摘（2026-12-24 19:27）
  // 記録、承認、リリースだけのPRは要らない
  const startReport =
    chosen.some((k) => k === "機能" || k === "不具合") ||
    (chosen.some((k) => ["文書", "設定", "依存"].includes(k)) &&
      prFiles.some((f) => /^(src|public)\//.test(f)));
  const needed = [
    ...new Set([
      ...chosen.flatMap((k) => requiredSteps[k]),
      ...(startReport ? ["S13"] : []),
    ]),
  ].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
  const steps = stepLines(body);
  for (const id of needed.filter((s) => s !== "S10")) {
    const step = steps.get(id);
    if (!step) found.push(`${id}：手順の記録の行がありません`);
    else if (!step.checked) found.push(`${id}：印が付いていません`);
    else if (placeholder.test(step.evidence))
      found.push(`${id}：根拠が書いてありません`);
    else if (/^対象外$/.test(step.evidence))
      found.push(`${id}：対象外の理由が書いてありません`);
    else if (
      id === "S11" &&
      !/docs\/records\/releases\/[^/\s)]+\.md/.test(step.evidence)
    )
      found.push(
        "S11：実行の記録（docs/records/releases/版.md）へのリンクがありません",
      );
    else if (id === "S7" && missingRecordFiles(prFiles).length > 0)
      // 印だけでは書き忘れが通るので、作業記録と使用量の記録の両方に行を足したかをファイルで確かめる（D-021）
      found.push(
        `S7：${missingRecordFiles(prFiles).join("、")} に行を足していません（docs/changes/ の追記でもよい）`,
      );
    else if (
      id === "S3" &&
      unchangedTestFiles(step.evidence, prFiles).length > 0
    )
      // 試験を足したと書いて、そのファイルを変えていない記録を通さない（D-076）
      found.push(
        `S3：根拠に書いた試験のファイル（${unchangedTestFiles(step.evidence, prFiles).join("、")}）を、このPRで変えていません`,
      );
    else if (id === "S13") {
      const problem = startReportProblem(step.evidence, {
        firstCommitAt,
        startRunOf,
      });
      if (problem) found.push(problem);
    } else if (id === "S12") {
      const linked = [
        ...step.evidence.matchAll(
          /docs\/records\/defects(?:\.md|\/D-\d+\.md)/g,
        ),
      ].map((m) => m[0]);
      if (linked.length === 0)
        found.push(
          "S12：不具合の記録（docs/records/defects/D-番号.md）へのリンクがありません",
        );
      // 1件1ファイルにしたので、リンクの先をこのPRで足したか直したかを確かめる（RT-16 のレビューの気づき）
      else if (!linked.some((f) => prFiles.includes(f)))
        found.push(
          `S12：リンクの先（${linked.join("、")}）を、このPRで足していません`,
        );
    }
  }
  if (!needed.includes("S10")) return found;

  const author = authorSession(body);
  if (!author)
    found.push(
      "作ったセッションが書いてありません（本文の「作ったセッション：」）",
    );
  const records = reviews.map(parseReview).filter(Boolean);
  const latest = records.at(-1);
  if (!latest) {
    found.push("S10：作成とは別のセッションのレビューの記録がありません");
    return found;
  }
  if (latest.role !== "レビュー")
    found.push("S10：レビューの記録の役割が「レビュー」ではありません");
  if (!latest.session)
    found.push("S10：レビューしたセッションが書いてありません");
  else if (latest.session === author) {
    found.push(
      "S10：作ったセッションと同じセッションのレビューは、レビューになりません",
    );
  }
  const s13 = steps.get("S13");
  if (
    needed.includes("S13") &&
    s13 &&
    startReportMissPattern.test(s13.evidence) &&
    latest.startReportMiss !== "確かめた"
  ) {
    found.push(
      "S13：着手の報告の漏れは、レビュー役の確認（レビューの記録の「- 着手の報告の漏れ：確かめた」）が要ります",
    );
  }
  if (latest.result !== "問題なし")
    found.push(`S10：最後のレビューの結果が「${latest.result ?? "無し"}」です`);
  const setupChanged = prFiles.filter((f) =>
    checkSetupFiles.some((re) => re.test(f)),
  );
  if (setupChanged.length > 0 && latest.checkSetup !== "緩んでいない") {
    found.push(
      `S10：確かめの仕組みのファイル（${setupChanged.join("、")}）を変えています。レビューの記録に「- 確かめの変更：緩んでいない」が要ります`,
    );
  }
  if (!latest.commit) {
    found.push("S10：見たコミットが書いてありません");
  } else {
    const changed = filesSince(latest.commit);
    if (changed === undefined) {
      found.push(
        `S10：見たコミット ${latest.commit} がこのPRの履歴にありません`,
      );
    } else {
      const own = new Set(prFiles);
      const after = changed.filter(
        (f) =>
          own.has(f) &&
          !isRecordOnlyFile(f) &&
          // 確かめの仕組みのファイルは、パッチが同じでも必ずもう一度レビューを通す
          (checkSetupFiles.some((re) => re.test(f)) ||
            !sameOwnChange(latest.commit, f)),
      );
      if (after.length > 0) {
        found.push(
          `S10：レビューの後に変わったファイルがあります（${after.join("、")}）。もう一度のレビューが要ります`,
        );
      }
    }
  }
  return found;
}

/**
 * 着手の報告（S13）と比べる、そのPRの作業の最初のコミットの時刻。
 * 先に同じ先のブランチへマージされた別のPRに入っていたコミットは、そのPRの作業で、そのPRの S13 で確かめ済みなので数えない。
 * 前のPRのブランチの上に作ったPRで、前のPRのコミットを最初のコミットに数えて、守れている報告を「後」としていた（#518）。
 * 数えないのは、別のPRがマージ済み（merged_at がある）で、先がこのPRと同じ時だけ。閉じただけのPRや、先の違うPRに入ったコミットは数える。
 * オーナーの指示（2026-12-25 18:33）「業務的に正しい状態かどうかで判断して」を受けたマネージャーの判断（19:01）
 */
export function ownFirstCommitAt(commits, pullsOf, { number, baseRef }) {
  const own = commits.find(
    ({ sha }) =>
      !pullsOf(sha).some(
        (pull) =>
          pull.number !== number &&
          Boolean(pull.merged_at) &&
          pull.base?.ref === baseRef,
      ),
  );
  return own?.date;
}

function ghJson(path) {
  const out = execFileSync("gh", ["api", "--paginate", "--slurp", path], {
    encoding: "utf8",
    maxBuffer: execMaxBuffer,
  });
  return JSON.parse(out).flat();
}

/**
 * レビューの記録として数えてよい書き手。公開リポジトリでは GitHub のだれでもレビューを出せるため、
 * リポジトリのオーナー、組織の人、共同作業者のレビューだけを数え、取り消された（DISMISSED）レビューは数えない（不具合の記録 D-063）
 * 開発の役とレビューの役は同じ goabot で書くため、これで防げるのは外の人のなりすましだけ。役の分かれは、セッションの識別子（本人の申告）と内部監査で見る（docs/process.md）
 */
export const trustedAssociations = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);

export function isTrustedReview(review) {
  return (
    trustedAssociations.has(review.author_association) &&
    review.state !== "DISMISSED"
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const repo = process.env.GITHUB_REPOSITORY;
  const number = process.env.PR_NUMBER;
  const [pr] = ghJson(`repos/${repo}/pulls/${number}`);
  // 取り消された（DISMISSED）レビューと、共同作業者などでない人のレビューは数えない（D-063）
  const reviews = ghJson(`repos/${repo}/pulls/${number}/reviews`)
    .filter(isTrustedReview)
    .map((r) => r.body);
  const prFiles = ghJson(
    `repos/${repo}/pulls/${number}/files?per_page=100`,
  ).map((f) => f.filename);
  const filesSince = (commit) => {
    try {
      const [compare] = ghJson(
        `repos/${repo}/compare/${commit}...${pr.head.sha}`,
      );
      if (compare.status === "diverged" || compare.status === "behind")
        return undefined;
      return (compare.files ?? []).map((f) => f.filename);
    } catch {
      return undefined;
    }
  };
  // このPRの、そのコミットでの変更（main との分かれ目からの差）のパッチ。ファイルごと
  const patchCache = new Map();
  const patchesAt = (commit) => {
    if (!patchCache.has(commit)) {
      try {
        const [compare] = ghJson(
          `repos/${repo}/compare/${pr.base.ref}...${commit}`,
        );
        patchCache.set(
          commit,
          new Map((compare.files ?? []).map((f) => [f.filename, f.patch])),
        );
      } catch {
        patchCache.set(commit, new Map());
      }
    }
    return patchCache.get(commit);
  };
  const sameOwnChange = (commit, file) =>
    sameChangedLines(
      patchesAt(commit).get(file),
      patchesAt(pr.head.sha).get(file),
    );
  const found = problems({
    body: pr.body ?? "",
    reviews,
    prFiles,
    filesSince,
    sameOwnChange,
    baseRef: pr.base.ref,
    firstCommitAt: ownFirstCommitAt(
      ghJson(`repos/${repo}/pulls/${number}/commits?per_page=100`).map((c) => ({
        sha: c.sha,
        date: c.commit.committer.date,
      })),
      (sha) => ghJson(`repos/${repo}/commits/${sha}/pulls`),
      { number: Number(number), baseRef: pr.base.ref },
    ),
    startRunOf: (id) => {
      try {
        const run = ghJson(`repos/${repo}/actions/runs/${id}`)[0];
        const [{ jobs }] = ghJson(`repos/${repo}/actions/runs/${id}/jobs`);
        // 別の作業の知らせを書いていないかを、レビューで見られるように題名を出す
        console.log(`S13 の実行 ${id}：${run.display_title}`);
        return { ...run, sentAt: sentAtOf(jobs) };
      } catch {
        return undefined;
      }
    },
  });
  if (found.length > 0) {
    console.error(
      `PRの記録に欠けがあります（docs/process.md）：\n${found.map((f) => `- ${f}`).join("\n")}`,
    );
    process.exit(1);
  }
  console.log("PRの記録はそろっています。");
}
