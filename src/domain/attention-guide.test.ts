import { attentionGuidesOf } from "./attention-guide";

describe("要確認の日の対処の案内（K-27）", () => {
  it("AC-K61 AC-C20 AC-A10 勤務表に出るどの要確認の印も、種類ごとの日数と、本人と上長・人事のすることにまとまる", () => {
    const byDate = new Map<string, readonly string[]>([
      ["2026-12-01", ["記録なし"]],
      ["2026-12-02", ["打刻漏れ", "休憩不足"]],
      ["2026-12-03", ["長時間", "残業の申請なし"]],
      ["2026-12-04", ["休日出勤の申請なし", "申請より45分長い"]],
      ["2026-12-05", ["18歳未満の深夜", "打刻漏れ"]],
      ["2026-12-06", ["休息不足"]],
      ["2026-12-07", ["パソコンとの差（ログオンより出勤が40分遅い）"]],
    ]);

    const guides = attentionGuidesOf(byDate);

    expect(guides.map(({ label, days }) => [label, days])).toEqual([
      ["記録なし", 1],
      ["打刻漏れ", 2],
      ["休憩不足", 1],
      ["休息不足", 1],
      ["パソコンとの差", 1],
      ["長時間", 1],
      ["申請なし", 2],
      ["申請との違い", 1],
      ["18歳未満の労働", 1],
    ]);
    guides.forEach((guide) => {
      expect(guide.what, guide.label).not.toBe("");
      expect(guide.self, guide.label).not.toBe("");
      expect(guide.manager, guide.label).not.toBe("");
    });
  });

  it("AC-K61 要確認の日が無い月は、何も出さない", () => {
    expect(attentionGuidesOf(new Map())).toEqual([]);
  });
});
