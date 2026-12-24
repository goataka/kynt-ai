// チェックリストの SEC-08（GitHub のセキュリティ機能が有効）を、GitHub の API で確かめる
// 使い方：node scripts/check-github-security.mjs（Security check の定期実行と手動で動く）
// - DEFAULT_TOKEN：ワークフローの GITHUB_TOKEN（security-events: read）。コードの検査の結果と、脆弱性の非公開の報告を読む
// - SETTINGS_TOKEN：このリポジトリだけを対象にした、Administration が読み取りだけの fine-grained トークン（Secret の SECURITY_SETTINGS_TOKEN）
//   secret scanning、push protection、Dependabot の知らせ、コードの検査の設定を読む。無い時は、その項目を「確かめられない」にする
// - トークンの値と応答の中身は出さない。出すのは項目ごとの有効、無効、読めないと、トークンの期限の日だけ
// - 読めない項目を有効と推測しない。読めない時は理由を書き、結果を「確かめられない」にする
// 出どころはオーナーの「GHAなどでチェックできるようにならないですか？」（2026-12-24 21:01）。設定の手順は docs/system-setup.md の 7-2
import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const ON = "有効";
export const OFF = "無効";
export const UNREAD = "読めない";

/** 項目の名前。チェックリストの SEC-08 の並び */
export const items = [
  ["secretScanning", "secret scanning"],
  ["pushProtection", "push protection"],
  ["dependabotAlerts", "Dependabot の知らせ"],
  ["codeScanning", "コードの検査"],
  ["privateReporting", "脆弱性の非公開の報告"],
];

/** コードの検査の結果を、動いていると見なす日数 */
export const recentDays = 35;
/** トークンの期限が近いと知らせる日数 */
export const expiryWarnDays = 30;

/**
 * API の応答から、項目ごとの状態とわけを決める
 * 各応答は { status, json, expiration } で、読まなかった時は undefined
 */
export function evaluate(
  { repo, vulnerabilityAlerts, defaultSetup, analyses, privateReporting },
  now,
) {
  const sa =
    repo?.status === 200 ? repo.json?.security_and_analysis : undefined;
  const admin = sa !== undefined && sa !== null;
  const fromSa = (key) => {
    if (!admin) return [UNREAD, "設定を読む権限のトークンが無い"];
    const status = sa[key]?.status;
    if (status === "enabled") return [ON, "リポジトリの設定"];
    if (status === "disabled") return [OFF, "リポジトリの設定"];
    return [UNREAD, "設定の値が無い"];
  };

  let dependabotAlerts;
  if (vulnerabilityAlerts?.status === 204)
    dependabotAlerts = [ON, "vulnerability-alerts が 204"];
  else if (admin && vulnerabilityAlerts?.status === 404)
    dependabotAlerts = [OFF, "vulnerability-alerts が 404"];
  else dependabotAlerts = [UNREAD, "設定を読む権限のトークンが無い"];

  let codeScanning;
  const latest =
    analyses?.status === 200 ? analyses.json?.[0]?.created_at : undefined;
  const ageDays = latest ? (now - Date.parse(latest)) / 86400000 : undefined;
  if (defaultSetup?.status === 200 && defaultSetup.json?.state === "configured")
    codeScanning = [ON, "既定の設定が configured"];
  else if (ageDays !== undefined && ageDays <= recentDays)
    codeScanning = [ON, `直近の検査の結果が ${Math.floor(ageDays)} 日前`];
  else if (
    defaultSetup?.status === 200 &&
    defaultSetup.json?.state === "not-configured"
  )
    codeScanning = [
      OFF,
      "既定の設定が not-configured で、直近の検査の結果も無い",
    ];
  else
    codeScanning = [
      UNREAD,
      ageDays !== undefined
        ? `直近の検査の結果が ${Math.floor(ageDays)} 日前で、設定を読む権限のトークンが無い`
        : "検査の結果も設定も読めない",
    ];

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
    secretScanning: fromSa("secret_scanning"),
    pushProtection: fromSa("secret_scanning_push_protection"),
    dependabotAlerts,
    codeScanning,
    privateReporting: privateReportingResult,
  };
}

/** 項目の状態を、チェックリストの結果の区分にする */
export function sec08Result(states) {
  const values = items.map(([key]) => states[key][0]);
  if (values.includes(OFF)) return "満たさない";
  if (values.every((v) => v === ON)) return "満たす";
  return "確かめられない";
}

/** トークンの期限（github-authentication-token-expiration の値）から、残りの日数を出す */
export function daysLeft(expiration, now) {
  if (!expiration) return undefined;
  const at = Date.parse(expiration.replace(" UTC", "Z").replace(" ", "T"));
  return Number.isNaN(at) ? undefined : Math.floor((at - now) / 86400000);
}

/** 監査の記録の「見つけたこと」の欄の文 */
export function noteOf(states, { hasSettingsToken, left }) {
  const parts = items.map(
    ([key, label]) => `${label}：${states[key][0]}（${states[key][1]}）`,
  );
  if (!hasSettingsToken) parts.push("Secret の SECURITY_SETTINGS_TOKEN が無い");
  else if (left !== undefined) {
    parts.push(`設定を読むトークンの期限まで ${left} 日`);
    if (left <= expiryWarnDays)
      parts.push("期限が近いので作り直す（docs/system-setup.md の 7-2）");
  }
  return parts.join("。");
}

async function main() {
  const repoName = process.env.GITHUB_REPOSITORY ?? "goataka/kynt-ai";
  const defaultToken = process.env.DEFAULT_TOKEN;
  const settingsToken = process.env.SETTINGS_TOKEN || undefined;
  const call = async (path, token) => {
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
      return {
        status: res.status,
        json,
        expiration:
          res.headers.get("github-authentication-token-expiration") ??
          undefined,
      };
    } catch {
      return undefined;
    }
  };
  const repo = await call("", settingsToken);
  const responses = {
    repo,
    vulnerabilityAlerts: await call("/vulnerability-alerts", settingsToken),
    defaultSetup: await call("/code-scanning/default-setup", settingsToken),
    analyses: await call("/code-scanning/analyses?per_page=1", defaultToken),
    privateReporting: await call(
      "/private-vulnerability-reporting",
      defaultToken,
    ),
  };
  if (responses.privateReporting?.status !== 200)
    responses.privateReporting =
      (await call("/private-vulnerability-reporting", settingsToken)) ??
      responses.privateReporting;
  const now = Date.now();
  const states = evaluate(responses, now);
  const left = daysLeft(repo?.expiration, now);
  const result = sec08Result(states);
  const note = noteOf(states, {
    hasSettingsToken: Boolean(settingsToken),
    left,
  });
  if (left !== undefined && left <= expiryWarnDays)
    console.log(`::warning::設定を読むトークンの期限まで ${left} 日です`);
  if (settingsToken && repo?.status === 401)
    console.log(
      "::warning::設定を読むトークンが使えません（期限切れか取り消し）",
    );
  console.log(`SEC-08 ${result}：${note}`);
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `result=${result}\nnote=${note}\n`,
    );
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
