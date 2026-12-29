// PRの本文を、短いメモから組み立てる。手順の記録の決まり文句はひな形（.github/pull_request_template.md）から取り、
// 作業記録と使用量の記録の時刻、着手の報告と最初のコミットの時刻は、追記のファイルとコミットから埋める
// 使い方：node scripts/build-pr-body.mjs メモのファイル > 本文のファイル。できた本文は pnpm run pr:body で確かめる
// 出どころ：オーナーの指示（2026-12-26 12:15）「リポジトリのトークン効率を改善する案を考えて実行して。」を受けたAIの案3。
// PRごとに同じ決まり文句を書き、書く量が多かった
import { execFileSync } from "node:child_process";
import { execMaxBuffer } from "./exec-buffer.mjs";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { requiredSteps } from "./check-pr-record.mjs";

/** メモを、頭の「名前：値」の行と、「---」の後の本文の前半（Before、After、How）に分ける */
export function parseNote(text) {
  const [head, ...rest] = text.split(/^---$/m);
  const fields = new Map();
  for (const line of head.split("\n")) {
    const m =
      /^([A-Za-z0-9]+|種類|枝|取り込む|着手|開始|セッション|題名|コミット|役割|記録|作業|回数)：(.*)$/.exec(
        line.trim(),
      );
    if (m) fields.set(m[1], m[2].trim());
  }
  return { fields, prose: rest.join("---").trim() };
}

/** ひな形の、手順の番号ごとの決まり文句（「：」の前まで） */
export function stepLabels(template) {
  const labels = new Map();
  for (const line of template.split("\n")) {
    const m = /^- \[ \] (S\d+ [^：]+)：/.exec(line);
    if (m) labels.set(m[1].split(" ")[0], m[1]);
  }
  return labels;
}

/**
 * 作業記録と使用量の記録の追記から、行の日付と時刻を拾う。
 * 作業記録の行の日付は、その行の上の日付の見出しで決める（日付をまたいだ記録を、最後の日の行と書かないため。#578、#589 のレビュー）
 */
export function recordTimes(workLog, usageLog) {
  const days = new Map();
  const add = (date, time) =>
    days.set(date, [...new Set([...(days.get(date) ?? []), time])]);
  let heading;
  for (const line of workLog.split("\n")) {
    heading = /^## (\d{4}-\d{2}-\d{2})/.exec(line)?.[1] ?? heading;
    const time = /^- (\d{2}:\d{2}) /.exec(line)?.[1];
    if (heading && time) add(heading, time);
  }
  const usage = [
    ...usageLog.matchAll(
      /^\| (\d{4}-\d{2}-\d{2}) \| [^|]+ \| (\d{2}:\d{2}) \|/gm,
    ),
  ];
  const lastUsage = usage.at(-1);
  if (lastUsage) add(lastUsage[1], lastUsage[2]);
  const dates = [...days].sort(([a], [b]) => a.localeCompare(b));
  return {
    // 着手の報告は、最初の行の日
    date: dates[0]?.[0],
    rows: dates
      .map(([date, times]) => `${date} ${times.join("、")}`)
      .join(" と "),
  };
}

/**
 * メモと集めた値から本文を作る。道具が埋めるのは、決まり文句と、コミットと追記のファイルから機械的に取れる値（S7 のファイル名と時刻、S13 の時刻）だけ。
 * 「試験を足した」「確かめた」「含めていない」のような、したかどうかとその根拠は、メモに無ければ「（根拠を書く）」のまま残し、PRの記録の確かめで止める（D-076、マネージャーの依頼 2026-12-26 12:22）
 */
export function buildBody({ note, template, branch, records, firstCommit }) {
  const { fields, prose } = parseNote(note);
  const kinds = (fields.get("種類") ?? "").split(/[、,]\s*/).filter(Boolean);
  const labels = stepLabels(template);
  const needed = new Set(kinds.flatMap((k) => requiredSteps[k] ?? []));
  needed.delete("S10");
  const touchesScreens = fields.get("画面") === "変える";
  if (kinds.some((k) => k === "機能" || k === "不具合") || touchesScreens)
    needed.add("S13");
  for (const id of fields.keys()) if (/^S\d+$/.test(id)) needed.add(id);
  const evidence = (id) => {
    if (fields.has(id)) return fields.get(id);
    if (id === "S7" && records.date) {
      const name = branch.replaceAll("/", "-");
      return `docs/changes/${name}.work-log.md と .usage-log.md の ${records.rows} の行`;
    }
    if (id === "S13" && fields.has("着手") && firstCommit)
      return `${records.date ?? ""} ${fields.get("着手")} にスレッドで報告（最初のコミットは ${firstCommit}）`.trim();
    return "（根拠を書く）";
  };
  const steps = [...needed]
    .sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)))
    .map((id) => `- [x] ${labels.get(id) ?? id}：${evidence(id)}`);
  return [
    prose,
    "",
    "## 変更の種類",
    "",
    ...kinds.map((k) => `- [x] ${k}`),
    "",
    "## 手順の記録",
    "",
    ...steps,
    "",
    `作ったセッション：${fields.get("セッション") ?? "（作ったセッションの識別子）"}`,
    "",
    "🤖 Generated with [Claude Code](https://claude.com/claude-code)",
    "",
  ].join("\n");
}

function git(...args) {
  return execFileSync("git", args, {
    encoding: "utf8",
    maxBuffer: execMaxBuffer,
  }).trim();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const noteFile = process.argv[2];
  if (!noteFile) {
    console.error("使い方：node scripts/build-pr-body.mjs メモのファイル");
    process.exit(2);
  }
  const branch = git("branch", "--show-current");
  const name = branch.replaceAll("/", "-");
  const read = (f) => (existsSync(f) ? readFileSync(f, "utf8") : "");
  const first = git(
    "log",
    "--reverse",
    "--format=%H",
    "origin/main..HEAD",
  ).split("\n")[0];
  const firstCommit = first
    ? execFileSync(
        "git",
        ["log", "-1", "--format=%cd", "--date=format-local:%H:%M:%S", first],
        {
          encoding: "utf8",
          maxBuffer: execMaxBuffer,
          env: { ...process.env, TZ: "Asia/Tokyo" },
        },
      ).trim()
    : undefined;
  process.stdout.write(
    buildBody({
      note: readFileSync(noteFile, "utf8"),
      template: readFileSync(".github/pull_request_template.md", "utf8"),
      branch,
      records: recordTimes(
        read(`docs/changes/${name}.work-log.md`),
        read(`docs/changes/${name}.usage-log.md`),
      ),
      firstCommit,
    }),
  );
}
