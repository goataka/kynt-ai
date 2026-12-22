// 作業記録と使用量の記録で、このPRで足した行の時刻が、書いた時より先になっていないかを確かめる
// 使い方：node scripts/check-record-times.mjs <元のブランチのコミット>（例：origin/main） [時刻を比べるコミット]
// 比べる時刻は、今のコミット（HEAD）の時刻。2つ目の引数にコミットを渡すと、その時刻で比べる（CI ではPRの先頭のコミット。試しのマージのコミットは main が進むたびに新しくなるため）。足した行はそれより前に書かれているため、時刻が5分を超えて先なら落とす
// 経緯は docs/records/defects.md の D-012
import { execFileSync } from "node:child_process";
import { execMaxBuffer } from "./exec-buffer.mjs";
import { fileURLToPath } from "node:url";

export const workLog = "docs/records/work-log.md";
export const usageLog = "docs/records/usage-log.md";
/** 時刻を見積もりで書いた時のずれを見逃さず、時計の小さな差では落とさない幅 */
export const allowanceMinutes = 5;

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
    if (jstToEpoch(date, time[1]) > now + allowanceMinutes * 60000)
      found.push({ line: i + 1, text });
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
    if (end > now + allowanceMinutes * 60000) found.push({ line: i + 1, text });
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

function main() {
  const base = process.argv[2];
  if (!base) {
    console.error("元のブランチのコミットを指定する（例：origin/main）");
    process.exit(2);
  }
  const timeOf = process.argv[3] || "HEAD";
  const now = Number(git(["log", "-1", "--format=%ct", timeOf]).trim()) * 1000;
  const problems = [
    ...futureWorkLogLines(
      readAt(base, workLog),
      readAt("HEAD", workLog),
      now,
    ).map((p) => ({ file: workLog, ...p })),
    ...futureUsageLogLines(
      readAt(base, usageLog),
      readAt("HEAD", usageLog),
      now,
    ).map((p) => ({ file: usageLog, ...p })),
  ];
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
