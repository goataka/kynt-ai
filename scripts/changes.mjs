// PRごとに1ファイルで書く追記（docs/changes/）を読み、まとめる道具。
// リリースノート、リリース情報のページの更新の履歴、作業記録、使用量の記録は、どのPRも同じ所に行を足すため、
// 1件マージするたびに残りのPRが衝突し、取り込みと再レビューを繰り返していた。取り込みの道具が、両方で変えた行を
// 2行とも残す誤りも出た（2026-12-25、#510、#515）。PRごとのファイルなら衝突しない。書き方は docs/changes/README.md
// 使い方：node scripts/changes.mjs assemble "### 第10版で変えたこと"（追記を元のファイルへ集め、追記のファイルを消す。リリースノートの行は、その見出しの終わりに足す。ふつうは release-version.mjs が呼ぶ）
//         node scripts/changes.mjs list（次の版に入るリリースノートの行を、書いた日の順に見せる。どのファイルも変えない）
import { execFileSync } from "node:child_process";
import { execMaxBuffer } from "./exec-buffer.mjs";
import {
  existsSync,
  readFileSync,
  readdirSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const changesDir = "docs/changes";
export const releaseNotesPath = "docs/release-notes.md";
export const releasesPagePath = "public/about/releases/index.html";
export const workLogPath = "docs/records/work-log.md";
export const usageLogPath = "docs/records/usage-log.md";

/** 追記のファイルの種類。名前の終わりで分ける */
export function kindOfChangeFile(path) {
  if (!path.startsWith(`${changesDir}/`) || !path.endsWith(".md")) return;
  const name = path.slice(changesDir.length + 1);
  if (name.includes("/") || name === "README.md") return;
  if (name.endsWith(".work-log.md")) return "work-log";
  if (name.endsWith(".usage-log.md")) return "usage-log";
  return "release";
}

/** 作業記録と使用量の記録の追記。記録だけのファイルとして扱い、レビューのやり直しを求めない */
export const isRecordOnlyChangeFile = (path) =>
  ["work-log", "usage-log"].includes(kindOfChangeFile(path));

const sectionOf = (text, title) => {
  const match = new RegExp(`^## ${title}\\s*$`, "m").exec(text);
  if (!match) return "";
  const rest = text.slice(match.index + match[0].length);
  const next = rest.search(/^## /m);
  return (next === -1 ? rest : rest.slice(0, next)).trim();
};

/**
 * リリースの追記を読む。date は書いた日（YYYY-MM-DD）、notes はリリースノートの行、history は更新の履歴の文
 */
export function parseReleaseChange(text) {
  const date = /^---\s*\n(?:[^\n]*\n)*?date:\s*(\d{4}-\d{2}-\d{2})/.exec(
    text,
  )?.[1];
  const notes = sectionOf(text, "リリースノート")
    .split(/\r?\n/)
    .filter((l) => l.startsWith("- "));
  const history = sectionOf(text, "更新の履歴")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .join("");
  return { date, notes, history };
}

/** リリースの追記の誤り。日付、リリースノートの行の形、更新の履歴の試すときの番号を見る */
export function releaseChangeProblems(text, today) {
  const { date, notes, history } = parseReleaseChange(text);
  const problems = [];
  if (!date) problems.push("先頭の date: が書いてありません（YYYY-MM-DD）");
  else if (today && date > today)
    problems.push(`date（${date}）が今日（${today}）より後です`);
  if (notes.length === 0 && !history)
    problems.push("「## リリースノート」か「## 更新の履歴」の中身がありません");
  for (const line of notes)
    if (!/^- \*\*[^*]+\*\*：\S/.test(line))
      problems.push(
        `リリースノートの行は「- **名前**：中身」の形にします：${line.slice(0, 30)}`,
      );
  if (history && !/試すなら、\s*E\d{3}/.test(history))
    problems.push(
      "更新の履歴に、試すときの番号がありません。「試すなら、E002 でログインし、（タブ）で…」の形で書き足してください",
    );
  return problems;
}

/** 作業記録の追記を、日付ごとの行にする */
export function workLogEntries(text) {
  const entries = [];
  let date;
  for (const line of text.split(/\r?\n/)) {
    const heading = /^## (\d{4}-\d{2}-\d{2})/.exec(line);
    if (heading) [, date] = heading;
    else if (date && /^- \d{1,2}:\d{2} /.test(line))
      entries.push({ date, line });
  }
  return entries;
}

/** 使用量の記録の追記の行 */
/** PRごとの追記の、ブランチを表す印。集める時と日次レポートで、PR の番号を引くのに使う */
export const branchMark = "ブランチ ";

/** 追記のファイル名から、ブランチの名前（/ を - にしたもの）を返す */
export const branchOfChangeFile = (path) =>
  path.replace(/^.*\//, "").replace(/\.usage-log\.md$/, "");

/** PR の欄が空の行に、ブランチの印を入れる */
export function markBranch(row, branch) {
  const cells = row.split("|");
  if (cells.length > 9 && ["", "-"].includes(cells[8].trim()))
    cells[8] = ` ${branchMark}${branch} `;
  return cells.join("|");
}

export const usageRows = (text) =>
  text.split(/\r?\n/).filter((l) => /^\| \d{4}-\d{2}-\d{2} \|/.test(l));

/** 集めない行：1行目の見出し、空行、表の見出しと区切り */
const isFrameLine = (line, index) =>
  line.trim() === "" ||
  (index === 0 && line.startsWith("# ")) ||
  /^\| 日付 \|/.test(line) ||
  /^\|( ?-+ ?\|)+\s*$/.test(line);

/** 作業記録と使用量の記録の追記で、集める時に読めず消えてしまう行を探す */
export function logChangeProblems(kind, text) {
  const lines = text.split(/\r?\n/);
  const problems = [];
  if (kind === "work-log") {
    let date;
    lines.forEach((line, index) => {
      if (isFrameLine(line, index)) return;
      const heading = /^## \d{4}-\d{2}-\d{2}$/.test(line);
      if (heading) date = line;
      else if (!date || !/^- \d{1,2}:\d{2} /.test(line))
        problems.push(
          `${index + 1} 行目が読めません。「## 年-月-日」の見出しと、その後の「- 時:分 」で始まる行だけにしてください：${line.slice(0, 60)}`,
        );
    });
    if (workLogEntries(text).length === 0)
      problems.push(
        "読める行がありません。「## 年-月-日」の見出しの後に「- 時:分 …」の行を書いてください",
      );
  } else if (kind === "usage-log") {
    lines.forEach((line, index) => {
      if (isFrameLine(line, index)) return;
      if (usageRows(line).length === 0)
        problems.push(
          `${index + 1} 行目が読めません。「| 年-月-日 | 開始 | …」の表の行だけにしてください：${line.slice(0, 60)}`,
        );
    });
    if (usageRows(text).length === 0)
      problems.push(
        "読める行がありません。「| 年-月-日 | 開始 | …」の表の行を書いてください",
      );
  }
  return problems;
}

/** 追記のうち、集めた後に元のファイルに残るはずの行（見出しと表の見出しを除くすべて） */
export const collectedLines = (kind, text) =>
  text
    .split(/\r?\n/)
    .filter((line, index) => !isFrameLine(line, index))
    .filter((line) => kind !== "work-log" || !/^## /.test(line));

const timeKey = (line) => {
  const [h, m] = /^- (\d{1,2}):(\d{2})/.exec(line).slice(1).map(Number);
  return h * 60 + m;
};

/** 作業記録に行を足す。日付の見出しがあればその節の終わりに、無ければ見出しを作る。同じ日の行は時刻の順にする */
export function addWorkLogLines(workLog, entries) {
  let text = workLog.replace(/\n*$/, "\n");
  const byDate = new Map();
  for (const { date, line } of entries)
    byDate.set(date, [...(byDate.get(date) ?? []), line]);
  for (const date of [...byDate.keys()].sort()) {
    const lines = byDate.get(date).sort((a, b) => timeKey(a) - timeKey(b));
    const heading = `## ${date}`;
    // 見出しの行の始まり。ファイルの先頭にある見出しも見つける
    const found = text.indexOf(`\n${heading}\n`);
    const at = text.startsWith(`${heading}\n`)
      ? 0
      : found === -1
        ? -1
        : found + 1;
    if (at === -1) {
      text += `\n${heading}\n\n${lines.join("\n")}\n`;
      continue;
    }
    const start = at + heading.length + 1;
    const next = text.indexOf("\n## ", start);
    const end = next === -1 ? text.length : next + 1;
    const body = text.slice(start, end).replace(/\n*$/, "\n");
    text = `${text.slice(0, start)}${body}${lines.join("\n")}\n${next === -1 ? "" : "\n"}${text.slice(end)}`;
  }
  return text;
}

/** リリースノートの「次の版で変えたこと」（版を付ける時は、その版の「変えたこと」）の終わりに行を足す */
export function addReleaseNotes(
  notes,
  lines,
  heading = "### 次の版で変えたこと",
) {
  if (lines.length === 0) return notes;
  const at = notes.indexOf(`\n${heading}\n`);
  if (at === -1)
    throw new Error(`${releaseNotesPath} に「${heading}」がありません`);
  const start = at + heading.length + 2;
  const next = notes.slice(start).search(/\n#{2,3} /);
  const end = next === -1 ? notes.length : start + next + 1;
  const body = notes.slice(start, end).replace(/\n*$/, "\n");
  return `${notes.slice(0, start)}${body}${lines.join("\n")}\n${next === -1 ? "" : "\n"}${notes.slice(end)}`;
}

const japaneseDate = (date) => {
  const [y, m, d] = date.split("-").map(Number);
  return `${y}年${m}月${d}日`;
};

export const escapeHtml = (text) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * リリース情報のページの更新の履歴に項目を足し、書いた日の順に並べる。同じ日の中は、今の順の後に足す
 * 終わりに足すだけだと、先に手で書いた項目より前の日の追記があった時に、並びの確かめ（check-release-info）で落ちる
 */
export function addHistoryEntries(page, entries) {
  if (entries.length === 0) return page;
  const start = page.indexOf('id="history-heading"');
  const end = page.indexOf("          </dl>", start);
  if (start === -1 || end === -1)
    throw new Error(`${releasesPagePath} の更新の履歴が見つかりません`);
  const added = entries.map(
    ({ date, text }) =>
      `            <div>\n              <dt>${japaneseDate(date)}</dt>\n              <dd>\n                ${escapeHtml(text)}\n              </dd>\n            </div>\n`,
  );
  const listStart = page.indexOf("\n", page.indexOf("<dl", start)) + 1;
  const items = page
    .slice(listStart, end)
    .split(/(?<=\n {12}<\/div>\n)/)
    .filter(Boolean);
  const dayOf = (item) => {
    const [, y, m, d] = /<dt>(\d+)年(\d+)月(\d+)日/.exec(item) ?? [];
    if (!y)
      throw new Error(
        `${releasesPagePath} の更新の履歴に、日付の読めない項目があります`,
      );
    return Number(y) * 10000 + Number(m) * 100 + Number(d);
  };
  const sorted = [...items, ...added].sort((a, b) => dayOf(a) - dayOf(b));
  return page.slice(0, listStart) + sorted.join("") + page.slice(end);
}

/** 追記のファイルの一覧（名前の順） */
export function changeFiles(dir = changesDir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .map((name) => join(dir, name).replace(/\\/g, "/"))
    .filter((path) => kindOfChangeFile(path))
    .sort();
}

/** 次の版に入るリリースノートの行を、書いた日の順に並べた文。changes は { path, text } の一覧 */
export function nextVersionDraft(changes) {
  const releases = changes
    .filter(({ path }) => kindOfChangeFile(path) === "release")
    .map(({ path, text }) => ({ path, ...parseReleaseChange(text) }))
    .sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""));
  const notes = releases.flatMap((r) => r.notes);
  const dates = [...new Set(releases.map((r) => r.date))];
  return [
    `# 次の版の下書き（追記 ${releases.length}件、リリースノート ${notes.length}行）`,
    ...dates.flatMap((date) => [
      "",
      `## ${date ?? "日付なし"}`,
      "",
      ...releases.filter((r) => r.date === date).flatMap((r) => r.notes),
    ]),
  ].join("\n");
}

export function assemble(heading) {
  const files = changeFiles();
  // 読めない行が1つでもあれば、どのファイルも書き換えずに止める。行が消えないように
  const unreadable = files.flatMap((f) =>
    logChangeProblems(kindOfChangeFile(f), readFileSync(f, "utf8")).map(
      (problem) => `${f}: ${problem}`,
    ),
  );
  if (unreadable.length > 0) {
    for (const problem of unreadable) console.error(problem);
    console.error(
      "直してから、もう一度集めてください。どのファイルも変えていません",
    );
    process.exit(1);
  }
  const releases = files
    .filter((f) => kindOfChangeFile(f) === "release")
    .map((f) => ({ file: f, ...parseReleaseChange(readFileSync(f, "utf8")) }))
    .sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""));
  const broken = releases.filter((r) => !r.date);
  if (broken.length > 0) {
    console.error(
      `date: の無い追記があります：${broken.map((r) => r.file).join("、")}`,
    );
    process.exit(1);
  }
  writeFileSync(
    releaseNotesPath,
    addReleaseNotes(
      readFileSync(releaseNotesPath, "utf8"),
      releases.flatMap((r) => r.notes),
      heading,
    ),
  );
  writeFileSync(
    releasesPagePath,
    addHistoryEntries(
      readFileSync(releasesPagePath, "utf8"),
      releases
        .filter((r) => r.history)
        .map((r) => ({ date: r.date, text: r.history })),
    ),
  );
  const workLogFiles = files.filter((f) => kindOfChangeFile(f) === "work-log");
  writeFileSync(
    workLogPath,
    addWorkLogLines(
      readFileSync(workLogPath, "utf8"),
      workLogFiles.flatMap((f) => workLogEntries(readFileSync(f, "utf8"))),
    ),
  );
  const rows = files
    .filter((f) => kindOfChangeFile(f) === "usage-log")
    // PR の欄が空なら、ブランチの印を入れる。日次レポートが PR の番号とマージの状態を引く
    .flatMap((f) =>
      usageRows(readFileSync(f, "utf8")).map((row) =>
        markBranch(row, branchOfChangeFile(f)),
      ),
    )
    .sort();
  if (rows.length > 0)
    writeFileSync(
      usageLogPath,
      `${readFileSync(usageLogPath, "utf8").replace(/\n*$/, "\n")}${rows.join("\n")}\n`,
    );
  for (const f of files) unlinkSync(f);
  execFileSync("npx", ["prettier", "--write", releasesPagePath], {
    stdio: "inherit",
    maxBuffer: execMaxBuffer,
  });
  console.log(`追記 ${files.length} ファイルを集めました`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === "assemble") assemble(process.argv[3]);
  else if (process.argv[2] === "list")
    console.log(
      nextVersionDraft(
        changeFiles().map((path) => ({
          path,
          text: readFileSync(path, "utf8"),
        })),
      ),
    );
  else {
    console.error("使い方：node scripts/changes.mjs assemble 見出し か list");
    process.exit(2);
  }
}
