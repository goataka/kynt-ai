// アプリの中から使い方を引けるようにする（10原則の「ヘルプと文書」）
// 使い方はサイトの中のページ（manual/feature-reference/）で読め、開いているタブの節を開く。ページの作り方は src/build/manual.ts
// 出どころ：外部の利用者 Muse の声（docs/records/feedback/2026-12-16-muse-0.1.0.md）「使い方のリンクが GitHub の文書へ飛ぶのも敷居が高い」

/** タブごとの、機能リファレンスの節の見出し */
export const manualSectionOfTab = {
  punch: "打刻",
  timesheet: "勤務表",
  request: "申請",
  leave: "休暇",
  overtime: "36協定",
  approval: "承認",
  status: "状況の一覧",
  shifts: "シフト",
  closing: "締めと出力",
  audit: "監査ログ",
  employees: "従業員の管理",
  company: "会社のルール",
  workStyles: "勤務形態",
  data: "データ管理",
  password: "パスワード",
} as const;

/** 機能リファレンスのページの、見出しの節へのリンク */
export function featureReferenceUrl(section: string): string {
  return `${import.meta.env.BASE_URL}manual/feature-reference/#${encodeURIComponent(section)}`;
}
