// 作業記録と使用量の記録で、このPRで足した行の時刻が、書いた時より先になっていないかを確かめる
// 使い方：node scripts/check-record-times.mjs <元のブランチのコミット>（例：origin/main） [時刻を比べるコミット]
// 比べる時刻は、その行を足したコミットの時刻（git blame で調べる）。2つ目の引数にコミットを渡すと、そのコミットの上で調べる（CI ではPRの先頭のコミット。試しのマージのコミットは main が進むたびに新しくなるため）。足した行はそのコミットより前に書かれているため、時刻が2分を超えて先なら落とす
// 前は PR の先頭のコミットの時刻と比べていたため、後のコミットで時刻が進むと、先に足した行の誤りを見逃した（版 0.6.0 の振り返りの RT-09）
// 経緯は docs/records/defects.md の D-012
import { execFileSync } from "node:child_process";
import { execMaxBuffer } from "./exec-buffer.mjs";
import { fileURLToPath } from "node:url";
import { kindOfChangeFile } from "./changes.mjs";

export const workLog = "docs/records/work-log.md";
export const usageLog = "docs/records/usage-log.md";
/** 時刻を見積もりで書いた時のずれを見逃さず、分の単位の切り捨てと時計の小さな差では落とさない幅。05:04 と書いて 05:00 にコミットした誤り（版 0.7.0）を見逃した5分から、2分に狭めた（RT-09） */
export const allowanceMinutes = 2;

const jstOffsetMs = 9 * 60 * 60 * 1000;

/** 日本時間の日付と時刻を、その時点のミリ秒にする */
export function jstToEpoch(date, time) {
  const [h, m] = time.split(":").map(Number);
  return Date.parse(`${date}T00:00:00Z`) - jstOffsetMs + (h * 60 + m) * 60000;
}

/** 元にない行（このPRで足した行）の数え上げ。同じ文の行が元にあれば、その数だけ差し引く */
function addedFlags(before, after) {
  const left = new Map();
  for (const l of before.split(/\r?\n/)) left.set(l, (left.get(l) ?? 0) + 1);
  return after.split(/\r?\n/).map((l) => {
    const n = left.get(l) ?? 0;
    if (n > 0) {
      left.set(l, n - 1);
      return false;
    }
    return true;
  });
}

/** now は比べる時刻のミリ秒か、行の番号（1から）からその行を足したコミットの時刻を返す関数 */
const limitOf = (now, line) =>
  (typeof now === "function" ? now(line) : now) + allowanceMinutes * 60000;

/** 作業記録の足した行のうち、時刻が先の行 */
export function futureWorkLogLines(before, after, now) {
  const lines = after.split(/\r?\n/);
  const added = addedFlags(before, after);
  const found = [];
  let date;
  lines.forEach((text, i) => {
    const heading = /^## (\d{4}-\d{2}-\d{2})/.exec(text);
    if (heading) {
      date = heading[1];
      return;
    }
    const time = /^- (\d{1,2}:\d{2}) /.exec(text);
    if (!added[i] || !time || !date) return;
    if (jstToEpoch(date, time[1]) > limitOf(now, i + 1))
      found.push({ line: i + 1, text });
  });
  return found;
}

/** ミリ秒の時点の、日本時間の日付（YYYY-MM-DD） */
export function jstDate(epoch) {
  return new Date(epoch + jstOffsetMs).toISOString().slice(0, 10);
}

/**
 * 作業記録の最後の見出しの下に足した行のうち、その日の見出しが無いまま前の日の節に入った行。
 * 行の時刻をコミットした日の時刻とみて、コミットの時刻より前なら、コミットした日の出来事で、その日の見出しが要る。
 * 日付が変わったのに見出しを足さず、12-24 の行が 12-23 の節に入った（版 0.7.0 の後の RT-09 の作業で見つけた D-056）
 */
export function missingHeadingLines(before, after, now) {
  const lines = after.split(/\r?\n/);
  const added = addedFlags(before, after);
  const lastHeadingIndex = lines.reduce(
    (last, text, i) => (/^## \d{4}-\d{2}-\d{2}/.test(text) ? i : last),
    -1,
  );
  if (lastHeadingIndex < 0) return [];
  const date = /^## (\d{4}-\d{2}-\d{2})/.exec(lines[lastHeadingIndex])[1];
  const found = [];
  lines.forEach((text, i) => {
    if (i <= lastHeadingIndex || !added[i]) return;
    const time = /^- (\d{1,2}:\d{2}) /.exec(text);
    if (!time) return;
    const committed = typeof now === "function" ? now(i + 1) : now;
    const committedDate = jstDate(committed);
    if (committedDate <= date) return;
    if (jstToEpoch(committedDate, time[1]) <= limitOf(now, i + 1))
      found.push({ line: i + 1, text, date: committedDate });
  });
  return found;
}

/** 使用量の記録の足した行のうち、終わりの時刻が先の行。終わりが始めより前なら日をまたいだとみる */
export function futureUsageLogLines(before, after, now) {
  const lines = after.split(/\r?\n/);
  const added = addedFlags(before, after);
  const found = [];
  lines.forEach((text, i) => {
    const row =
      /^\| (\d{4}-\d{2}-\d{2}) \| (\d{1,2}:\d{2}) \| (\d{1,2}:\d{2}) \|/.exec(
        text,
      );
    if (!added[i] || !row) return;
    const start = jstToEpoch(row[1], row[2]);
    let end = jstToEpoch(row[1], row[3]);
    if (end < start) end += 24 * 60 * 60000;
    if (end > limitOf(now, i + 1)) found.push({ line: i + 1, text });
  });
  return found;
}

const git = (args) =>
  execFileSync("git", args, { encoding: "utf8", maxBuffer: execMaxBuffer });

const readAt = (rev, file) => {
  try {
    return git(["show", `${rev}:${file}`]);
  } catch {
    return "";
  }
};

/** git blame で、行の番号（1から）ごとに、その行を足したコミットの時刻（ミリ秒）を出す */
export function blameTimes(porcelain) {
  const times = [];
  const commitTime = new Map();
  let sha;
  let line;
  for (const text of porcelain.split("\n")) {
    const head = /^([0-9a-f]{40}) \d+ (\d+)/.exec(text);
    if (head) {
      [, sha] = head;
      line = Number(head[2]);
      if (commitTime.has(sha)) times[line] = commitTime.get(sha);
      continue;
    }
    const time = /^committer-time (\d+)/.exec(text);
    if (time && sha) {
      commitTime.set(sha, Number(time[1]) * 1000);
      times[line] = commitTime.get(sha);
    }
  }
  return times;
}

const blameAt = (rev, file) => {
  try {
    return blameTimes(git(["blame", "--line-porcelain", rev, "--", file]));
  } catch {
    return [];
  }
};

function main() {
  const base = process.argv[2];
  if (!base) {
    console.error("元のブランチのコミットを指定する（例：origin/main）");
    process.exit(2);
  }
  const timeOf = process.argv[3] || "HEAD";
  const headTime =
    Number(git(["log", "-1", "--format=%ct", timeOf]).trim()) * 1000;
  // 行を足したコミットの時刻。調べられない行（まだコミットしていない行など）は、比べるコミットの時刻を使う
  const timesOf = (file) => {
    const times = blameAt(timeOf, file);
    return (line) => times[line] ?? headTime;
  };
  // PRごとの作業記録と使用量の記録の追記（docs/changes/）も、元のファイルと同じ決まりで確かめる
  const changed = git(["diff", "--name-only", `${base}...${timeOf}`, "--"])
    .split("\n")
    .filter(Boolean);
  const workLogs = [
    workLog,
    ...changed.filter((f) => kindOfChangeFile(f) === "work-log"),
  ];
  const usageLogs = [
    usageLog,
    ...changed.filter((f) => kindOfChangeFile(f) === "usage-log"),
  ];
  const problems = [
    ...workLogs.flatMap((file) =>
      futureWorkLogLines(
        readAt(base, file),
        readAt(timeOf, file),
        timesOf(file),
      ).map((p) => ({ file, ...p })),
    ),
    ...usageLogs.flatMap((file) =>
      futureUsageLogLines(
        readAt(base, file),
        readAt(timeOf, file),
        timesOf(file),
      ).map((p) => ({ file, ...p })),
    ),
  ];
  const headings = workLogs.flatMap((file) =>
    missingHeadingLines(
      readAt(base, file),
      readAt(timeOf, file),
      timesOf(file),
    ).map((p) => ({ file, ...p })),
  );
  if (headings.length > 0) {
    console.error(
      "作業記録の最後の節の日付より後の日に書いた行があります。その日の見出し（## 日付）を足し、その下に書いてください（D-056）",
    );
    for (const p of headings)
      console.error(
        `- ${p.file}:${p.line}（${p.date} の見出しが要る） ${p.text.slice(0, 60)}`,
      );
    process.exit(1);
  }
  if (problems.length === 0) {
    console.log("足した記録の行の時刻は、コミットの時刻より先ではありません");
    return;
  }
  console.error(
    `足した記録の行の時刻が、コミットの時刻より${allowanceMinutes}分を超えて先です。書く前に TZ=Asia/Tokyo date +%H:%M で今の時刻を確かめてください。前の日の出来事や、main を取り込んで新しい日の節に入った自分の行は、出来事の日の節へ移してください（D-012）`,
  );
  for (const p of problems)
    console.error(`- ${p.file}:${p.line} ${p.text.slice(0, 60)}`);
  process.exit(1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
