// 日次レポートのレビューの節のために、日本時間のある日に付いたレビューの記録をPRごとに数える
// 使い方：node scripts/count-reviews.mjs 2026-12-16 [見るPRの数（既定は30）]
// 決まりは docs/records/daily-reports/README.md の「書く人」。回数を覚えで書かない（不具合の記録 D-005）
import { execFileSync } from "node:child_process";
import { execMaxBuffer } from "./exec-buffer.mjs";
import { fileURLToPath } from "node:url";
import { isTrustedReview } from "./check-pr-record.mjs";

/** レビューの一覧から、日本時間でその日に付いたレビューの記録の結果を返す。共同作業者などでない人のレビューは数えない（D-063） */
export function reviewsOn(day, reviews) {
  return reviews
    .filter(isTrustedReview)
    .filter((r) => r.body?.startsWith("## レビューの記録"))
    .filter((r) => {
      const jst = new Date(Date.parse(r.submitted_at) + 9 * 3600 * 1000);
      return jst.toISOString().slice(0, 10) === day;
    })
    .map((r) => r.body.match(/^- 結果：(.+)$/m)?.[1] ?? "不明");
}

function main() {
  const [day, count = "30"] = process.argv.slice(2);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day ?? "")) {
    console.error("日付を 2026-12-16 の形で指定する");
    process.exit(2);
  }
  const gh = (path) =>
    JSON.parse(
      execFileSync("gh", ["api", path], {
        encoding: "utf8",
        maxBuffer: execMaxBuffer,
      }),
    );
  const pulls = gh(
    `repos/{owner}/{repo}/pulls?state=all&sort=updated&direction=desc&per_page=${count}`,
  );
  for (const pr of pulls) {
    const results = reviewsOn(
      day,
      gh(`repos/{owner}/{repo}/pulls/${pr.number}/reviews?per_page=100`),
    );
    if (results.length > 0)
      console.log(
        `#${pr.number}：${results.length}回（${results.join("、")}）`,
      );
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
