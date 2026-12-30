// 定期の自動確認（.github/workflows/security-check.yml）の結果を、監査の記録の形の Markdown にする
// 各ステップの結果（success、failure、skipped）を環境変数で受け取る
// 根拠：docs/security/checklist.md の「結果の残し方」
import { fileURLToPath } from "node:url";

/**
 * ステップの結果を、チェックリストの結果の区分にする
 * @param {...(string | undefined)} outcomes
 */
export function toResult(...outcomes) {
  if (outcomes.some((outcome) => outcome === "failure")) return "満たさない";
  if (
    outcomes.length > 0 &&
    outcomes.every((outcome) => outcome === "success")
  ) {
    return "満たす";
  }
  return "確かめられない";
}

/**
 * @param {Record<string, string | undefined>} env
 * @param {Date} now
 */
export function buildReport(env, now) {
  const date = now.toISOString().slice(0, 10);
  const rows = [
    [
      "SEC-01",
      toResult(env.SEC01_FILES, env.SEC01_TEXT),
      "ファイルと、この35日のPR、Issue、コメント",
    ],
    [
      "SEC-02",
      toResult(env.SEC02),
      "secretlint。履歴は Leaks の毎週の実行で確かめる",
    ],
    ["SEC-03", toResult(env.SEC01_FILES), "試しのデータを含むファイル"],
    [
      "SEC-04",
      toResult(env.SEC04),
      "pnpm audit と、使ってよい部品の判断基準（kynt-ai と kynt-ai-team のすべての部品）。Dependabot の知らせは自動では見られない",
    ],
    ["SEC-05", toResult(env.SEC05), "check-security.mjs workflows"],
    [
      "SEC-06",
      toResult(env.SEC06_CODEOWNERS, env.SEC06_RULESET),
      "CODEOWNERS とルールセット。共同作業者はオーナーが確かめる",
    ],
    [
      "SEC-07",
      toResult(env.SEC07),
      "ビルドした画面の CSP、noindex、外部の読み込み、秘密情報",
    ],
    [
      "SEC-08",
      env.SEC08_RESULT || "確かめられない",
      env.SEC08_NOTE || "check-github-security.mjs が動いていない",
    ],
    ["SEC-09", "確かめられない", "作業記録を見てAIが確かめる"],
    ["SEC-10", "確かめられない", "作業記録とPRを見てAIが確かめる"],
  ];
  return [
    `# ${date} 情報セキュリティの確認（自動）`,
    "",
    `- 確かめた日：${date}`,
    "- 確かめた人：CI（Security check の定期実行）",
    `- 対象の版：${env.GITHUB_SHA ?? "不明"}`,
    `- 実行：${env.RUN_URL ?? "不明"}`,
    "",
    "## 結果",
    "",
    "| ID | 結果 | 見つけたこと | Issue |",
    "| --- | --- | --- | --- |",
    ...rows.map(([id, result, note]) => `| ${id} | ${result} | ${note} | |`),
    "",
    "満たさない項目の場所は、実行のログに出ている。中身はログに出さない",
    "",
  ].join("\n");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.stdout.write(buildReport(process.env, new Date()));
}
