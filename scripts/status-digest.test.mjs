import {
  anomaliesOf,
  anomalySection,
  japanDate,
  planRows,
  rolesDueToday,
} from "./status-digest.mjs";

const plan = [
  "| 日 | 作業 | 終わりの条件 |",
  "| 12/13 | 計画を作る。12/13 に済ませた | 条件 |",
  "| 12/14 | 受け入れ確認 | 条件 |",
  "| 12/15 | 準拠の確認。12/13 に前倒しで済ませた | 条件 |",
  "| 12/27から12/28 | 受け入れと切り替え | 条件 |",
].join("\n");

describe("planRows", () => {
  it("今日の行と、過ぎて済んだと書いていない行を分ける", () => {
    expect(planRows(plan, { month: 12, day: 15 })).toEqual({
      today: ["12/15：準拠の確認。12/13 に前倒しで済ませた"],
      overdue: ["12/14：受け入れ確認"],
    });
  });

  it("期間の行は、その間ずっと今日の行にする", () => {
    expect(planRows(plan, { month: 12, day: 28 }).today).toEqual([
      "12/27から12/28：受け入れと切り替え",
    ]);
  });
});

describe("rolesDueToday", () => {
  const roles = [
    "## 役割と点検",
    "| 役割 | 確かめること | 時機 | 定期 |",
    "| --- | --- | --- | --- |",
    "| 計画 | 着手漏れ | 毎日 | 毎日 |",
    "| 文書 | リンク | 毎週 | 毎週水曜 |",
    "| 準拠 | 全行 | 毎月 | 毎月1日 |",
    "| リリース | 判定メモ | 前 | - |",
    "## 自動の確認",
    "| 確かめること | 仕組み | 時機 | 毎日 |",
  ].join("\n");

  it("毎日、その曜日、月の1日の役割を選ぶ", () => {
    expect(rolesDueToday(roles, { day: 1, weekday: 3 })).toEqual([
      "計画：着手漏れ",
      "文書：リンク",
      "準拠：全行",
    ]);
    expect(rolesDueToday(roles, { day: 2, weekday: 2 })).toEqual([
      "計画：着手漏れ",
    ]);
  });
});

describe("japanDate", () => {
  it("日本時間の日付と曜日にする", () => {
    expect(japanDate(new Date("2026-12-14T16:00:00Z"))).toEqual({
      year: 2026,
      month: 12,
      day: 15,
      weekday: 2,
    });
  });
});

describe("異常の節", () => {
  it("異常が無い時は1行目でなしと分かる", () => {
    expect(anomalySection(anomaliesOf({}))[0]).toBe("**異常：なし**");
  });

  it("着手漏れ、監視、main の確かめ、新しい不具合や要望、要約の失敗を数えて並べる", () => {
    const lines = anomalySection(
      anomaliesOf({
        overdue: ["12/20：版の検証"],
        monitorOpen: [12],
        failedRuns: ["ci.yml（https://example.com/run）"],
        newDiscussions: ["Discussions #5（不具合の報告）"],
        errors: ["Discussions を読めない"],
      }),
    );
    expect(lines[0]).toBe("**異常：あり（5件）**");
    expect(lines).toContain("- 計画の着手漏れ：12/20：版の検証");
    expect(lines).toContain("- 監視の Issue が開いている：#12");
    expect(lines).toContain(
      "- 新しい不具合の報告や要望：Discussions #5（不具合の報告）",
    );
  });
});
