// PRごとに1ファイルで書く追記（docs/changes/）を読み、まとめる道具。
// リリースノート、リリース情報のページの更新の履歴、作業記録、使用量の記録は、どのPRも同じ所に行を足すため、
// 1件マージするたびに残りのPRが衝突し、取り込みと再レビューを繰り返していた。取り込みの道具が、両方で変えた行を
// 2行とも残す誤りも出た（2026-12-25、#510、#515）。PRごとのファイルなら衝突しない。書き方は docs/changes/README.md
// 使い方：node scripts/changes.mjs assemble "### 第10版で変えたこと"（追記を元のファイルへ集め、追記のファイルを消す。リリースノートの行は、その見出しの終わりに足す。ふつうは release-version.mjs が呼ぶ）
//         node scripts/changes.mjs list（次の版に入るリリースノートの行を、書いた日の順に見せる。どのファイルも変えない）
import { execFileSync } from "node:child_process";
import { execMaxBuffer } from "./exec-buffer.mjs";
import { readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  branchOfChangeFile,
  changeFiles,
  collectedLines,
  kindOfChangeFile,
  logChangeProblems,
  markBranch,
  usageLogPath,
  usageRows,
  workLogEntries,
  workLogPath,
} from "kynt-ai-team/scripts/change-log.mjs";

// 作業記録と使用量の記録の読み方は、kynt-ai-team と同じものを使う
export * from "kynt-ai-team/scripts/change-log.mjs";

export const releaseNotesPath = "docs/release-notes.md";
export const releasesPagePath = "public/about/releases/index.html";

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
  execFileSync("npx", ["--no", "--", "prettier", "--write", releasesPagePath], {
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
