// チェックリストの SEC-08（GitHub のセキュリティ機能が有効）を、ワークフローの GITHUB_TOKEN だけで確かめる
// 使い方：node scripts/check-github-security.mjs（Security check の定期実行と手動で動く）
// - 追加のトークンは使わない。オーナーの指示（2026-12-24 23:34）「トークンは使わない範囲で把握して。」
// - 確かめる：Dependabot の知らせ、コードの検査、脆弱性の非公開の報告（GITHUB_TOKEN の security-events: read で読む）
// - 範囲の外：secret scanning と push protection。設定は管理者の権限でしか読めず、画面でしか分からない
//   秘密情報の混入は SEC-02（secretlint、gitleaks）で別に確かめる
// - Dependabot の知らせは、GITHUB_TOKEN に読む権限が無い時（403 と「Resource not accessible by integration」）だけ範囲の外にする。
//   2026-12-24 にこのブランチで動かし、この応答だった。依存の脆弱性は SEC-04（pnpm audit）で別に確かめる
//   ほかの読めない時（ほかの 403、404、500、通信の失敗）は「読めない」にし、SEC-08 を「確かめられない」にする
// - 応答の中身は出さない。出すのは項目ごとの有効、無効、読めない、範囲の外だけ
// - 読めない項目を有効と推測しない
// 出どころはオーナーの「GHAなどでチェックできるようにならないですか？」（2026-12-24 21:01）
import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const ON = "有効";
export const OFF = "無効";
export const UNREAD = "読めない";
export const OUT = "範囲の外";

/** 確かめる項目。チェックリストの SEC-08 の並び */
export const items = [
  ["dependabotAlerts", "Dependabot の知らせ"],
  ["codeScanning", "コードの検査"],
  ["privateReporting", "脆弱性の非公開の報告"],
];

/** 追加のトークンなしでは読めず、画面でしか分からない設定 */
export const outOfScope = ["secret scanning", "push protection"];

/** 範囲の外の項目の代わりの根拠 */
export const substitutes =
  "秘密情報の混入は SEC-02（secretlint、gitleaks）、依存の脆弱性は SEC-04（pnpm audit）で確かめる";

/** GITHUB_TOKEN に Dependabot の知らせを読む権限が無い時の応答 */
export const noPermissionMessage = "Resource not accessible by integration";

/** コードの検査の結果を、動いていると見なす日数 */
export const recentDays = 35;

/**
 * API の応答から、項目ごとの状態とわけを決める
 * 各応答は { status, json } で、読まなかった時は undefined
 */
export function evaluate({ dependabot, analyses, privateReporting }, now) {
  let dependabotAlerts;
  const message = String(dependabot?.json?.message ?? "");
  if (dependabot?.status === 200)
    dependabotAlerts = [ON, "知らせの一覧を読めた"];
  else if (dependabot?.status === 403 && /disabled/i.test(message))
    dependabotAlerts = [OFF, "知らせが無効と返った"];
  else if (dependabot?.status === 403 && message === noPermissionMessage)
    dependabotAlerts = [OUT, `GITHUB_TOKEN では読めない（403 ${message}）`];
  else
    dependabotAlerts = [
      UNREAD,
      `読めない（${dependabot?.status ?? "応答なし"}${message ? ` ${message}` : ""}）`,
    ];

  let codeScanning;
  const latest =
    analyses?.status === 200 ? analyses.json?.[0]?.created_at : undefined;
  const ageDays = latest ? (now - Date.parse(latest)) / 86400000 : undefined;
  if (ageDays !== undefined && ageDays <= recentDays)
    codeScanning = [ON, `直近の検査の結果が ${Math.floor(ageDays)} 日前`];
  else if (ageDays !== undefined)
    codeScanning = [
      OFF,
      `直近の検査の結果が ${Math.floor(ageDays)} 日前で、${recentDays} 日を超える`,
    ];
  else codeScanning = [UNREAD, "検査の結果を読めない"];

  let privateReportingResult;
  if (
    privateReporting?.status === 200 &&
    typeof privateReporting.json?.enabled === "boolean"
  )
    privateReportingResult = privateReporting.json.enabled
      ? [ON, "private-vulnerability-reporting"]
      : [OFF, "private-vulnerability-reporting"];
  else
    privateReportingResult = [
      UNREAD,
      "private-vulnerability-reporting を読めない",
    ];

  return {
    dependabotAlerts,
    codeScanning,
    privateReporting: privateReportingResult,
  };
}

/** 範囲の中の項目の状態を、チェックリストの結果の区分にする。範囲の外は数えない */
export function sec08Result(states) {
  const values = items.map(([key]) => states[key][0]).filter((v) => v !== OUT);
  if (values.includes(OFF)) return "満たさない";
  if (values.every((v) => v === ON)) return "満たす";
  return "確かめられない";
}

/** 監査の記録の「見つけたこと」の欄の文 */
export function noteOf(states) {
  const parts = items
    .filter(([key]) => states[key][0] !== OUT)
    .map(([key, label]) => `${label}：${states[key][0]}（${states[key][1]}）`);
  const out = [
    ...items
      .filter(([key]) => states[key][0] === OUT)
      .map(([key, label]) => `${label}（${states[key][1]}）`),
    ...outOfScope,
  ];
  parts.push(`範囲の外（画面でしか分からない）：${out.join("、")}`);
  parts.push(`代わりの根拠：${substitutes}`);
  return parts.join("。");
}

async function main() {
  const repoName = process.env.GITHUB_REPOSITORY ?? "goataka/kynt-ai";
  const token = process.env.DEFAULT_TOKEN;
  const call = async (path) => {
    if (!token) return undefined;
    try {
      const res = await fetch(
        `https://api.github.com/repos/${repoName}${path}`,
        {
          headers: {
            authorization: `Bearer ${token}`,
            accept: "application/vnd.github+json",
            "x-github-api-version": "2022-11-28",
          },
        },
      );
      const text = await res.text();
      let json;
      try {
        json = text ? JSON.parse(text) : undefined;
      } catch {
        json = undefined;
      }
      return { status: res.status, json };
    } catch {
      return undefined;
    }
  };
  const responses = {
    dependabot: await call("/dependabot/alerts?per_page=1&state=open"),
    analyses: await call("/code-scanning/analyses?per_page=1"),
    privateReporting: await call("/private-vulnerability-reporting"),
  };
  const states = evaluate(responses, Date.now());
  const result = sec08Result(states);
  const note = noteOf(states);
  console.log(`SEC-08 ${result}：${note}`);
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `result=${result}\nnote=${note}\n`,
    );
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
