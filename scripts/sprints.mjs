// スプリント（1日4回の区切り）の目標と振り返りを作業記録から読み、書き漏れを見つける。状況の要約（status-digest.mjs）が使う
// 書き方：作業記録に「AI、計画：スプリント（12/29 昼）の目標：…」「…の振り返り：…」と書く（docs/process.md の「スプリント」）
// わけ：2026-12-23 の夕方の区切りの後、目標と振り返りが書かれなくなったのに、6日のあいだ誰も気づかなかった
import { readFileSync } from "node:fs";
import { changeFiles, kindOfChangeFile, workLogPath } from "./changes.mjs";

/** 区切りの名前と、始まりの時（日本時間）。夜は22時から翌朝7時の前まで */
const slots = [
  ["朝", 7],
  ["昼", 12],
  ["夕方", 18],
  ["夜", 22],
];

/** 作業記録の全文。まだ集めていないPRごとの記録も入れる */
export const workLogText = (
  files = changeFiles(),
  read = (path) => readFileSync(path, "utf8"),
) =>
  [workLogPath, ...files.filter((f) => kindOfChangeFile(f) === "work-log")]
    .map(read)
    .join("\n");

const nameOf = (day, slot) =>
  `${day.getUTCMonth() + 1}/${day.getUTCDate()} ${slot}`;

/** 日付（YYYY-MM-DD）と時刻（HH:MM）の入る区切り。例：12/22 夜（12/23 の5時も入る） */
export function sprintOf(date, time) {
  const day = new Date(`${date}T00:00:00Z`);
  const hour = Number(time.slice(0, 2));
  const slot = slots.findLast(([, from]) => hour >= from);
  if (slot) return nameOf(day, slot[0]);
  day.setUTCDate(day.getUTCDate() - 1);
  return nameOf(day, "夜");
}

/** 作業記録の行を、日付と時刻と文に分ける */
function entriesOf(text) {
  const entries = [];
  let date;
  for (const line of text.split("\n")) {
    date = /^## (\d{4}-\d{2}-\d{2})/.exec(line)?.[1] ?? date;
    const [, time, body] = /^- (\d{2}:\d{2}) (.*)$/.exec(line) ?? [];
    if (date && time) entries.push({ date, time, body });
  }
  // PRごとの記録はファイルの名前の順に並ぶので、書いた順に並べ直す
  return entries.sort((a, b) =>
    `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`),
  );
}

/** 区切りごとの目標と振り返りの文。同じ区切りに2つあれば後のもの */
export function sprintRecords(text) {
  const records = new Map();
  for (const { body } of entriesOf(text)) {
    const [, sprint, kind, note] =
      /^AI、[^：]*：スプリント（(\d+\/\d+ (?:朝|昼|夕方|夜))）の(目標|振り返り)：(.*)$/.exec(
        body,
      ) ?? [];
    if (sprint)
      records.set(sprint, { ...records.get(sprint), [kind]: note.trim() });
  }
  return records;
}

/**
 * day（YYYY-MM-DD）の前の晩から夕方までの4つの区切りのうち、作業の記録があるのに目標か振り返りの無いもの
 * 最後に作業した区切りの振り返りは、次の区切りで書くので求めない
 */
export function missingSprintRecords(text, day) {
  const records = sprintRecords(text);
  const before = new Date(`${day}T00:00:00Z`);
  before.setUTCDate(before.getUTCDate() - 1);
  const previous = before.toISOString().slice(0, 10);
  const sprints = [
    sprintOf(previous, "22:00"),
    ...["07:00", "12:00", "18:00"].map((time) => sprintOf(day, time)),
  ];
  const worked = new Set(
    entriesOf(text)
      .filter(({ date }) => date === previous || date === day)
      .map(({ date, time }) => sprintOf(date, time)),
  );
  const active = sprints.filter((sprint) => worked.has(sprint));
  return active.flatMap((sprint, i) => {
    const record = records.get(sprint) ?? {};
    return [
      ...(record["目標"] ? [] : [`${sprint} の目標`]),
      ...(record["振り返り"] || i === active.length - 1
        ? []
        : [`${sprint} の振り返り`]),
    ];
  });
}

/** 要約の節。いちばん新しい目標と振り返り、前の日の書き漏れを出す */
export function sprintSection(text, day) {
  const records = [...sprintRecords(text)];
  const last = (kind) => {
    const [sprint, record] = records.findLast(([, r]) => r[kind]) ?? [];
    if (!sprint) return "無い";
    const note = record[kind];
    return `${sprint}：${note.length > 200 ? `${note.slice(0, 200)}…` : note}`;
  };
  const missing = missingSprintRecords(text, day);
  return [
    "## スプリント",
    "",
    `- **いちばん新しい目標**：${last("目標")}`,
    `- **いちばん新しい振り返り**：${last("振り返り")}`,
    `- **${day} の書き漏れ**：${missing.length === 0 ? "無い" : missing.join("、")}`,
    "",
  ];
}
