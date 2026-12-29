// GitHub Actions の仕事のログを読む
// 新しい gh は、ログに画面の色などの制御文字があると、読むのを断る（不具合の記録 D-086）。
// 断らないようにする印は、古い gh には無いので、無いと言われた時だけ印なしで読む

const allow = "--allow-escape-sequences";

/**
 * @param {(command: string, args: string[]) => string} run 標準エラーを stderr に持つ例外を投げること
 * @param {string} repo 持ち主/リポジトリ
 * @param {number | string} id 仕事の番号
 */
export function jobLog(run, repo, id) {
  const path = `repos/${repo}/actions/jobs/${id}/logs`;
  try {
    return run("gh", ["api", allow, path]);
  } catch (error) {
    if (!String(error?.stderr ?? "").includes(`unknown flag: ${allow}`))
      throw error;
    return run("gh", ["api", path]);
  }
}
