// スプリント（1日4回の区切り）の目標と振り返りを作業記録から読み、書き漏れを見つける。状況の要約（status-digest.mjs）が使う
// 書き方：作業記録に「AI、計画：スプリント（12/29 昼）の目標：…」「…の振り返り：…」と書く（docs/process.md の「スプリント」）
// わけ：2026-12-23 の夕方の区切りの後、目標と振り返りが書かれなくなったのに、6日のあいだ誰も気づかなかった
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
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

/** 目標か振り返りの行の、決まった形 */
const recordLine =
  /^AI、[^：]*：スプリント（(\d+\/\d+ (?:朝|昼|夕方|夜))）の(目標|振り返り)：(.*)$/;

/** この日から、書き方の違いを知らせる。前の日の記録は、マージ済みで直せない */
const formatFrom = "2027-01-01";

/**
 * 目標か振り返りを書いているのに、決まった形でないため、書き漏れの確かめが読めない行
 * わけ：2026-12-31 に、名前の後に時刻を付けたり、ほかの文の途中に続けて書いたりして、3つの抜けに翌朝まで気づかなかった（版 0.14.0 の振り返りの後のマネージャーの指摘）
 */
export const misformattedSprintRecords = (text) =>
  entriesOf(text).filter(
    ({ date, body }) =>
      date >= formatFrom &&
      !recordLine.test(body) &&
      /スプリント（[^）]*）の(?:目標|振り返り)：/.test(body),
  );

/** 区切りごとの目標と振り返りの文。同じ区切りに2つあれば後のもの */
export function sprintRecords(text) {
  const records = new Map();
  for (const { body } of entriesOf(text)) {
    const [, sprint, kind, note] = recordLine.exec(body) ?? [];
    if (sprint)
      records.set(sprint, { ...records.get(sprint), [kind]: note.trim() });
  }
  return records;
}

/**
 * day（YYYY-MM-DD）の前の晩から夕方までに作業した区切りのうち、目標か振り返りの無いもの
 * 振り返りは、次に作業する区切りの始まりに書く。そのため、最後に作業した区切りの分は、次に作業した日の要約で見る
 */
export function missingSprintRecords(text, day) {
  const records = sprintRecords(text);
  const before = new Date(`${day}T00:00:00Z`);
  before.setUTCDate(before.getUTCDate() - 1);
  const from = `${before.toISOString().slice(0, 10)} 22:00`;
  const at = ({ date, time }) => `${date} ${time}`;
  const sprintsOf = (entries) => [
    ...new Set(entries.map(({ date, time }) => sprintOf(date, time))),
  ];
  const entries = entriesOf(text);
  const active = sprintsOf(
    entries.filter((e) => at(e) >= from && at(e) < `${day} 22:00`),
  );
  if (active.length === 0) return [];
  const lastBefore = sprintsOf(entries.filter((e) => at(e) < from)).slice(-1);
  const lacks = (sprint, kind) =>
    records.get(sprint)?.[kind] ? [] : [`${sprint} の${kind}`];
  return [
    ...lastBefore.flatMap((sprint) => lacks(sprint, "振り返り")),
    ...active.flatMap((sprint, i) => [
      ...lacks(sprint, "目標"),
      ...(i === active.length - 1 ? [] : lacks(sprint, "振り返り")),
    ]),
  ];
}

/** 要約の節。いちばん新しい目標と振り返り、前の日の書き漏れを出す。text が空なら、作業記録を読めなかった */
export function sprintSection(text, day) {
  if (!text)
    return ["## スプリント", "", "- 作業記録を読めなかったので出せない", ""];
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

// `pnpm lint` で、書き方の違う行を知らせる
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const wrong = misformattedSprintRecords(workLogText());
  if (wrong.length > 0) {
    console.error(
      "スプリントの目標か振り返りの書き方が違います。1つを1行で「- 時:分 AI、計画：スプリント（1/1 朝）の目標：…」の形で書いてください（docs/process.md の「スプリント」）",
    );
    for (const { date, time, body } of wrong)
      console.error(`- ${date} ${time} ${body.slice(0, 80)}`);
    process.exit(1);
  }
  console.log("スプリントの目標と振り返りの書き方に、違いはありません");
}
