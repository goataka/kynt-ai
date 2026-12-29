// 直近7日のやり直しの多い所を、多い順に上位だけ出す。毎週火曜の状況の要約（status-digest.mjs）に入り、減らす対象を選ぶ材料にする
// 使い方：GH_TOKEN=… GH_REPO=owner/name node scripts/rework-ranking.mjs [2026-12-29]（日付を省くと今日。その日の前の7日を数える）
// 実測：GitHub のPRとレビューの記録。推定：使用量の記録に書いた、ツール呼び出しの目安。トークンの数は取れないため、分けて出す
// 出どころ：オーナーの依頼（2026-12-26 13:00）の案7から、マネージャーが採用したもの（13:00）
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  branchOfChangeFile,
  changeFiles,
  kindOfChangeFile,
  markBranch,
  usageRows,
} from "./changes.mjs";
import { isTrustedReview } from "./check-pr-record.mjs";
import { prLookup, usagePath } from "./daily-report.mjs";
import { execMaxBuffer } from "./exec-buffer.mjs";

const top = 3;
const dayMs = 86400000;
const japanDay = (iso) =>
  new Date(Date.parse(iso) + 9 * 3600 * 1000).toISOString().slice(0, 10);
const addDays = (day, n) =>
  new Date(Date.parse(day) + n * dayMs).toISOString().slice(0, 10);

/** today の前の7日。始まりと終わりの日を含む */
export const weekBefore = (today) => ({
  first: addDays(today, -7),
  last: addDays(today, -1),
});

/** PRの本文の「変更の種類」で印の付いたもの */
export function kindsOf(body) {
  const section =
    /^## 変更の種類\s*$([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(
      (body ?? "").replaceAll("\r", ""),
    )?.[1] ?? "";
  const kinds = [...section.matchAll(/^- \[x\] (\S+)/gim)].map((m) => m[1]);
  return kinds.length > 0 ? kinds : ["種類の記録なし"];
}

/** 差し戻しの理由の種類。レビューの記録の「理由：」に、この言葉のどれか1つを書く（docs/process.md の「記録の形」） */
export const returnReasons = [
  "確かめの落ち",
  "記録の食い違い",
  "動きの漏れ",
  "説明と画像",
  "そのほか",
];

/** 1件のPRの、レビューの記録の回数、差し戻しの回数、問題なしの後にもう一度見た回数 */
export function reworkOf(reviews) {
  const records = reviews
    .filter(isTrustedReview)
    .filter((r) => r.body?.startsWith("## レビューの記録"))
    .sort((a, b) => Date.parse(a.submitted_at) - Date.parse(b.submitted_at));
  const results = records.map((r) =>
    /^- 結果：(.+)$/m.exec(r.body)?.[1]?.startsWith("問題なし"),
  );
  return {
    reviews: results.length,
    returned: results.filter((ok) => !ok).length,
    again: results.slice(0, -1).filter((ok) => ok).length,
    // 差し戻しの理由。書いていないか、決めた言葉でなければ「書いていない」に数える
    reasons: records
      .filter((_, i) => !results[i])
      .map(({ body }) => {
        const reason = /^- 理由：\s*(\S+)/m.exec(body)?.[1];
        return returnReasons.includes(reason) ? reason : "書いていない";
      }),
  };
}

const countDown = (a, b) =>
  b.returned + b.again - (a.returned + a.again) || b.reviews - a.reviews;

/** 目安の欄の「ツール呼び出し 約16回」の数。書いていなければ undefined */
export const callsOf = (estimate) => {
  const n = /ツール呼び出し\s*約?\s*(\d+)\s*回/.exec(estimate ?? "")?.[1];
  return n === undefined ? undefined : Number(n);
};

/** 使用量の記録の行から、期間の中の作業と、ツール呼び出しの目安を取り出す */
export function estimatesOf(rows, { first, last }) {
  return rows.flatMap((row) => {
    const cells = row.split("|").map((c) => c.trim());
    const [, day, , , work, , , estimate, pr] = cells;
    const calls = callsOf(estimate);
    return first <= day && day <= last && calls !== undefined
      ? [{ work, calls, pr }]
      : [];
  });
}

/** マージ1件あたりの回数の基準。2026-12-20 から 12-26 の値（差し戻し115回、再レビュー101回、マージ219件） */
export const baseline = { returned: 115 / 219, again: 101 / 219 };

/** 先週の値、基準、差の1行。オーナーに毎週伝える */
export function trendLine(merged) {
  const part = (label, key) => {
    const now = merged.reduce((n, pr) => n + pr[key], 0) / merged.length;
    const [nowText, baseText] = [now, baseline[key]].map((x) => x.toFixed(2));
    const diff = Number(nowText) - Number(baseText);
    const sign = diff > 0 ? "+" : diff < 0 ? "-" : "±";
    return `${label} ${nowText}回（基準 ${baseText}回、差 ${sign}${Math.abs(diff).toFixed(2)}回）`;
  };
  return merged.length === 0
    ? "- **マージ1件あたり**：マージが無いので比べない"
    : `- **マージ1件あたり**：${part("差し戻し", "returned")}、${part("再レビュー", "again")}`;
}

/** まとめの節。merged は { number, title, kinds, reviews, returned, again } の一覧 */
export function reworkLines(merged, estimates, { first, last }) {
  const out = [`## やり直しの多い所（${first} から ${last}）`, ""];
  const sum = (list, key) => list.reduce((n, x) => n + x[key], 0);
  out.push(trendLine(merged));
  out.push(
    `- **実測（GitHub の記録）**：マージ ${merged.length}件、レビュー ${sum(merged, "reviews")}回、差し戻し ${sum(merged, "returned")}回、問題なしの後の再レビュー ${sum(merged, "again")}回`,
  );
  const reasons = new Map();
  for (const reason of merged.flatMap((pr) => pr.reasons ?? []))
    reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
  if (reasons.size > 0)
    out.push(
      `  - 差し戻しの理由：${[...reasons]
        .sort((a, b) => b[1] - a[1])
        .map(([reason, n]) => `${reason} ${n}回`)
        .join("、")}`,
    );
  const byKind = new Map();
  // 種類が2つ以上のPRは、それぞれの種類に数える
  for (const pr of merged)
    for (const kind of pr.kinds)
      byKind.set(kind, [...(byKind.get(kind) ?? []), pr]);
  const kinds = [...byKind]
    .map(([kind, prs]) => ({
      kind,
      count: prs.length,
      reviews: sum(prs, "reviews"),
      returned: sum(prs, "returned"),
      again: sum(prs, "again"),
    }))
    .sort((a, b) => countDown(a, b) || b.count - a.count);
  for (const k of kinds.slice(0, top))
    out.push(
      `  - ${k.kind}：${k.count}件で、差し戻し ${k.returned}回、再レビュー ${k.again}回（1件あたり ${((k.returned + k.again) / k.count).toFixed(1)}回）`,
    );
  const worst = merged
    .filter((pr) => pr.returned + pr.again > 0)
    .sort(countDown)
    .slice(0, top);
  for (const pr of worst)
    out.push(
      `  - #${pr.number} ${pr.title}：差し戻し ${pr.returned}回、再レビュー ${pr.again}回`,
    );
  const total = sum(estimates, "calls");
  out.push(
    estimates.length === 0
      ? "- **推定（作業した側が書いた目安）**：記録なし"
      : `- **推定（作業した側が書いた目安）**：ツール呼び出し 合わせて約${total}回（${estimates.length}件の作業）`,
  );
  for (const e of [...estimates]
    .sort((a, b) => b.calls - a.calls)
    .slice(0, top))
    out.push(`  - ${e.work}：約${e.calls}回${e.pr ? `（${e.pr}）` : ""}`);
  out.push(
    "- **使い方**：コスト管理の役が上位の1つか2つだけを選び、次の週の直す対象にする。差し戻しは中身の直し、再レビューは取り込みや後からの変更が原因のことが多い",
    "",
  );
  return out;
}

/** GitHub と使用量の記録から、まとめの節を作る。gh は GitHub の API を読む関数 */
export function reworkSection(gh, repo, today) {
  const week = weekBefore(today);
  const pulls = [];
  // 更新の新しい順に、期間より前に更新が止まったPRが出るまで読む
  for (let page = 1; page <= 5; page++) {
    const got = gh(
      `repos/${repo}/pulls?state=all&sort=updated&direction=desc&per_page=100&page=${page}`,
    );
    pulls.push(...got);
    if (got.length < 100 || japanDay(got.at(-1).updated_at) < week.first) break;
  }
  const inWeek = (iso) =>
    iso && week.first <= japanDay(iso) && japanDay(iso) <= week.last;
  const merged = pulls
    .filter((pr) => inWeek(pr.merged_at))
    .map((pr) => ({
      number: pr.number,
      title: pr.title,
      kinds: kindsOf(pr.body),
      ...reworkOf(gh(`repos/${repo}/pulls/${pr.number}/reviews?per_page=100`)),
    }));
  const lookup = prLookup(pulls);
  const rows = [
    ...usageRows(readFileSync(usagePath, "utf8")),
    ...changeFiles()
      .filter((f) => kindOfChangeFile(f) === "usage-log")
      .flatMap((f) =>
        usageRows(readFileSync(f, "utf8")).map((row) =>
          markBranch(row, branchOfChangeFile(f)),
        ),
      ),
  ];
  const estimates = estimatesOf(rows, week).map((e) => {
    const pr = lookup(e.pr ?? "");
    return { ...e, pr: pr ? `#${pr.number}` : "" };
  });
  return reworkLines(merged, estimates, week);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const gh = (path) =>
    JSON.parse(
      execFileSync("gh", ["api", path], {
        encoding: "utf8",
        maxBuffer: execMaxBuffer,
      }),
    );
  const today = process.argv[2] ?? japanDay(new Date().toISOString());
  console.log(reworkSection(gh, process.env.GH_REPO, today).join("\n"));
}
