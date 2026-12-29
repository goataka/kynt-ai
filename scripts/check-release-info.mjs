// リリースノートの「入っている機能」と、利用者向けのリリース情報のページが食い違っていないかを確かめる
// 使い方：node scripts/check-release-info.mjs
// リリースノートの機能（- **名前**：）ごとに、ページに data-feature="名前" の項目が要る。逆も同じ
// 更新の履歴の、2026-12-23 以後の項目には、試すときの番号（「試すなら、E002 でログインし…」）が要る。版を公開した知らせの項目は除く（D-039）
// 更新の履歴の2つの項目が1つにつながっていないかも確かめる（D-043）
// 版ごとの変化（data-release）に、リリースノートの版（## 実証版 第N版、## 次の版（準備中））が漏れなくあるかも確かめる。リリース情報を版ごとの変化に絞った時に足した
// package.json の版が、リリースノートの最初の版（- **版**：）と、ページの data-version と合うことも確かめる（NF-02）
// 根拠：Agent.md の「利用者向けの文書」
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  changeFiles,
  kindOfChangeFile,
  logChangeProblems,
  releaseChangeProblems,
} from "./changes.mjs";

export const releaseNotesPath = "docs/release-notes.md";
export const releasesPagePath = "public/about/releases/index.html";
export const packagePath = "package.json";

/** リリースノートの最初の「### 入っている機能」の節から、機能の名前を取り出す */
export function featuresInReleaseNotes(markdown) {
  const lines = markdown.split("\n");
  const start = lines.findIndex((line) => line.trim() === "### 入っている機能");
  if (start === -1) return [];
  const names = [];
  for (const line of lines.slice(start + 1)) {
    if (/^#{1,3} /.test(line)) break;
    const match = /^- \*\*(.+?)\*\*：/.exec(line);
    if (match) names.push(match[1]);
  }
  return names;
}

/** リリースノートの最初の「- **版**：」の値を取り出す。無ければ undefined */
export function versionInReleaseNotes(markdown) {
  return /^- \*\*版\*\*：(\d+\.\d+\.\d+)/m.exec(markdown)?.[1];
}

/** ページの最初の data-version の値を取り出す。無ければ undefined */
export function versionInPage(html) {
  return /data-version="([^"]+)"/.exec(html)?.[1];
}

/** ページの data-feature の値を取り出す */
export function featuresInPage(html) {
  return [...html.matchAll(/data-feature="([^"]+)"/g)].map((m) => m[1]);
}

/** 試すときの番号を求め始めた日。この日より前の項目は見ない（D-039） */
export const tryStepsSince = "2026-12-23";

/** 更新の履歴の項目（日付と文）を取り出す。日付は年-月-日にする */
export function historyEntriesInPage(html) {
  return [
    ...html.matchAll(
      /<dt>(\d{4})年(\d{1,2})月(\d{1,2})日<\/dt>\s*<dd>([\s\S]*?)<\/dd>/g,
    ),
  ].map(([, year, month, day, text]) => ({
    date: `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`,
    text: text.replace(/\s+/g, " ").trim(),
  }));
}

/** 試すときの番号が無い項目を返す。版をまとめた知らせと、公開の知らせの項目は除く */
export function entriesWithoutTrySteps(entries) {
  return entries.filter(
    ({ date, text }) =>
      date >= tryStepsSince &&
      !/実証版\s*第\d+版/.test(text) &&
      !/試すなら、\s*E\d{3}/.test(text),
  );
}

/**
 * 2つの項目が1つにつながった更新の履歴を返す。取り込みの衝突を手で直した時に、間の閉じと開きが抜けた（D-043）
 * 1つの項目に「次の版に向けて」か「試すなら、」が2回以上ある項目と、<dt> が1つでない <div> を見る
 */
export function mergedHistoryProblems(html) {
  const start = html.indexOf("history-heading");
  const section =
    start === -1 ? "" : html.slice(start, html.indexOf("</dl>", start));
  const entries = historyEntriesInPage(section)
    .filter(
      ({ text }) =>
        (text.match(/次の版に向けて/g) ?? []).length > 1 ||
        (text.match(/試すなら、/g) ?? []).length > 1,
    )
    .map(({ date, text }) => `${date} の「${text.slice(0, 30)}…」`);
  // <div> ごとに <dt> が1つだけあるか
  // 文は見出しに出さず、何番目の項目かと <dt> の数だけを出す（HTML を文に直さない）
  const blocks = [...section.matchAll(/<div>([\s\S]*?)<\/div>/g)]
    .map(([, block], index) => ({
      index,
      count: (block.match(/<dt>/g) ?? []).length,
    }))
    .filter(({ count }) => count !== 1)
    .map(({ index, count }) => `${index + 1}番目の項目に <dt> が ${count} 個`);
  return [...entries, ...blocks];
}

/** 日本時間の今日（YYYY-MM-DD） */
export function todayInJapan(now = Date.now()) {
  return new Date(now + 9 * 3600000).toISOString().slice(0, 10);
}

/**
 * 更新の履歴の日付の誤り。前の項目より前の日付と、今日より後の日付を返す。
 * 版 0.5.0 で、日付の誤りをレビューで直した（#387、版 0.5.0 の振り返りの RT-02）
 */
export function historyDateProblems(entries, today) {
  return entries.flatMap(({ date, text }, i) => {
    const label = `${date} の「${text.slice(0, 30)}…」`;
    if (date > today) return [`${label}が今日（${today}）より後`];
    if (i > 0 && date < entries[i - 1].date)
      return [`${label}が前の項目（${entries[i - 1].date}）より前`];
    return [];
  });
}

/** リリースノートの版の名前（第N版、次の版） */
export function releasesInNotes(markdown) {
  return [
    ...markdown.matchAll(/^## (?:実証版 (第\d+版)|(次の版)（準備中）)$/gm),
  ].map((m) => m[1] ?? m[2]);
}

/** ページの版ごとの変化（data-release）の名前 */
export function releasesInPage(html) {
  return [...html.matchAll(/data-release="([^"]+)"/g)].map((m) => m[1]);
}

/** 道具が残した「（書く）」が消えていない文書。files は [名前, 中身] */
export function leftoverProblems(files) {
  return files
    .filter(([, text]) => text.includes("（書く）"))
    .map(
      ([path, text]) =>
        `${path}: 「（書く）」が ${text.split("（書く）").length - 1}か所残っています。読んで決めたことに書き換えてください`,
    );
}

/** 版ごとの記録（ひな形を除く） */
function releaseDocuments() {
  return [
    "docs/release-decision",
    "docs/records/releases",
    "docs/records/retrospectives",
    "docs/compliance/audits",
    "docs/security/audits",
  ].flatMap((directory) =>
    readdirSync(directory)
      .filter((name) => /^\d.*\.md$/.test(name))
      .map((name) => [
        `${directory}/${name}`,
        readFileSync(`${directory}/${name}`, "utf8"),
      ]),
  );
}

/** 食い違いを返す。両方に同じ名前があれば空 */
export function compareFeatures(notes, page) {
  const pageSet = new Set(page);
  const notesSet = new Set(notes);
  return {
    missingInPage: notes.filter((name) => !pageSet.has(name)),
    missingInNotes: page.filter((name) => !notesSet.has(name)),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const notesText = readFileSync(releaseNotesPath, "utf8");
  const pageText = readFileSync(releasesPagePath, "utf8");
  const notes = featuresInReleaseNotes(notesText);
  const page = featuresInPage(pageText);
  const { missingInPage, missingInNotes } = compareFeatures(notes, page);
  const { version } = JSON.parse(readFileSync(packagePath, "utf8"));
  const versionProblems = [
    [releaseNotesPath, versionInReleaseNotes(notesText), "- **版**："],
    [releasesPagePath, versionInPage(pageText), 'data-version="…"'],
  ].filter(([, found]) => found !== version);
  for (const [path, found, where] of versionProblems) {
    console.error(
      `${path}: 版が ${found ?? "ありません"} です。${packagePath} の ${version} に合わせてください（${where}）`,
    );
  }
  for (const name of missingInPage) {
    console.error(
      `${releasesPagePath}: リリースノートの「${name}」がありません。利用者の言葉で1から2行を足してください`,
    );
  }
  for (const name of missingInNotes) {
    console.error(
      `${releaseNotesPath}: リリース情報のページの「${name}」が、入っている機能にありません`,
    );
  }
  const withoutTrySteps = entriesWithoutTrySteps(
    historyEntriesInPage(pageText),
  );
  for (const { date, text } of withoutTrySteps) {
    console.error(
      `${releasesPagePath}: 更新の履歴の ${date} の「${text.slice(0, 30)}…」に、試すときの番号がありません。「試すなら、E002 でログインし、（タブ）で…」の形で書き足してください`,
    );
  }
  const dateProblems = historyDateProblems(
    historyEntriesInPage(pageText),
    todayInJapan(),
  );
  for (const problem of dateProblems) {
    console.error(
      `${releasesPagePath}: 更新の履歴の日付の誤りです。${problem}。書いた日の日付にし、古い順に並べてください`,
    );
  }
  const releases = compareFeatures(
    releasesInNotes(notesText),
    releasesInPage(pageText),
  );
  for (const name of releases.missingInPage) {
    console.error(
      `${releasesPagePath}: 版ごとの変化に「${name}」がありません。何が変わったかを1から2行で、data-release="${name}" の項目に書いてください`,
    );
  }
  for (const name of releases.missingInNotes) {
    console.error(
      `${releasesPagePath}: 版ごとの変化の「${name}」が、リリースノートにありません`,
    );
  }
  const merged = mergedHistoryProblems(pageText);
  for (const problem of merged) {
    console.error(
      `${releasesPagePath}: 更新の履歴の項目がつながっています。${problem}。項目ごとに <div><dt>日付</dt><dd>…</dd></div> に分けてください`,
    );
  }
  // PRごとの追記（docs/changes/）も、同じ決まりで確かめる。まとめる前に誤りに気づけるように
  const changeProblems = changeFiles()
    .filter((f) => kindOfChangeFile(f) === "release")
    .flatMap((f) =>
      releaseChangeProblems(readFileSync(f, "utf8"), todayInJapan()).map(
        (problem) => `${f}: ${problem}`,
      ),
    );
  // 作業記録と使用量の記録の追記も、集める時に読める形かを確かめる
  for (const f of changeFiles())
    for (const problem of logChangeProblems(
      kindOfChangeFile(f),
      readFileSync(f, "utf8"),
    ))
      changeProblems.push(`${f}: ${problem}`);
  changeProblems.push(...leftoverProblems(releaseDocuments()));
  for (const problem of changeProblems) console.error(problem);
  if (
    notes.length === 0 ||
    changeProblems.length +
      merged.length +
      dateProblems.length +
      missingInPage.length +
      missingInNotes.length +
      releases.missingInPage.length +
      releases.missingInNotes.length +
      versionProblems.length +
      withoutTrySteps.length >
      0
  ) {
    if (notes.length === 0) {
      console.error(`${releaseNotesPath}: 入っている機能が読めません`);
    }
    process.exit(1);
  }
  console.log(
    `リリース情報はリリースノートと合っています（版 ${version}、${notes.length} 機能）`,
  );
}
