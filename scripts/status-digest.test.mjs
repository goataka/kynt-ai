import { readFileSync } from "node:fs";
import {
  failedNotices,
  reasonLines,
  reasonsOf,
  japanDate,
  planRows,
  rolesDueToday,
  rolesPath,
} from "./status-digest.mjs";

const plan = [
  "| 日 | 作業 | 終わりの条件 |",
  "| 12/13 | 計画を作る。12/13 に済ませた | 条件 |",
  "| 12/14 | 受け入れ確認 | 条件 |",
  "| 12/15 | 準拠の確認。12/13 に前倒しで済ませた | 条件 |",
  "| 12/27から12/28 | 受け入れと切り替え | 条件 |",
].join("\n");

describe("failedNotices", () => {
  const run = (display_title, time, conclusion) => ({
    display_title,
    conclusion,
    created_at: `2026-12-30T${time}:00Z`,
    html_url: "https://example.com/run",
  });
  /** 成功した実行のうち、送る知らせが無かったものは、届いた時刻が無い */
  const sentAt = (r) => (r.empty ? undefined : r.created_at);

  it("落ちた着手の後に、題名を変えて送り直して届いた着手を添える", () => {
    expect(
      failedNotices(
        [
          run("着手：別の作業", "05:00", "success"),
          run("着手：割増賃金の表（新-88）", "01:56", "success"),
          run("知らせ（E2Eの後）", "01:55", "success"),
          run("着手：新-88", "01:54", "failure"),
          run("着手：前の作業", "01:00", "success"),
        ],
        sentAt,
      ),
    ).toEqual([
      "Slack への「着手：新-88」（https://example.com/run）。この後の 2026-12-30 10:56 に「着手：割増賃金の表（新-88）」が届いた",
    ]);
  });

  it("着手のほかは、同じ名前で、届いたことの残る実行だけを、届いたと数える", () => {
    const failed = run("知らせ（E2Eの後）", "01:00", "failure");
    const none = [
      run("着手：新-1", "02:00", "success"),
      run("知らせ（公開の基準の後）", "02:00", "success"),
      { ...run("知らせ（E2Eの後）", "03:00", "success"), empty: true },
      run("知らせ（E2Eの後）", "00:30", "success"),
      run("知らせ（E2Eの後）", "03:30", "skipped"),
    ];
    expect(failedNotices([failed, ...none], sentAt)).toEqual([
      "Slack への「知らせ（E2Eの後）」（https://example.com/run）。この後、同じ種類の知らせは届いていない",
    ]);
    const sent = run("知らせ（E2Eの後）", "04:00", "success");
    expect(failedNotices([failed, ...none, sent], sentAt)[0]).toContain(
      "この後の 2026-12-30 13:00 に「知らせ（E2Eの後）」が届いた",
    );
  });

  it("時間切れと取り消しも、送れなかった知らせに数え、成功と飛ばした実行は数えない", () => {
    const names = ["failure", "timed_out", "cancelled", "startup_failure"];
    const runs = [...names, "success", "skipped", null].map((c) =>
      run(`知らせ（${c}）`, "01:00", c),
    );
    expect(failedNotices(runs, sentAt)).toHaveLength(names.length);
  });
});

describe("planRows", () => {
  it("今日の行と、過ぎて済んだと書いていない行を分ける", () => {
    expect(planRows(plan, { month: 12, day: 15 })).toEqual({
      today: ["12/15：準拠の確認。12/13 に前倒しで済ませた"],
      overdue: ["12/14：受け入れ確認"],
    });
  });

  it("使わないと書いた行は、今日の行にも遅れにも出さない", () => {
    const unused = [
      "| 12/25 | （使わない。年末の凍結はしない）予備 | 条件 |",
      "| 12/26 | （使わない。年末の凍結はしない）凍結 | 条件 |",
    ].join("\n");
    expect(planRows(unused, { month: 12, day: 26 })).toEqual({
      today: [],
      overdue: [],
    });
  });

  it("期間の行は、その間ずっと今日の行にする", () => {
    expect(planRows(plan, { month: 12, day: 28 }).today).toEqual([
      "12/27から12/28：受け入れと切り替え",
    ]);
  });
});

describe("rolesDueToday", () => {
  it("kynt-ai-team の固定した版の役割の表から、毎日、毎週、毎月の役割を読める", () => {
    const roles = rolesDueToday(readFileSync(rolesPath, "utf8"), {
      day: 1,
      weekday: 3,
    });
    // 毎日の役割、水曜の役割、毎月1日の役割
    for (const name of ["運用", "文書", "法令の準拠"])
      expect(roles.some((line) => line.includes(name))).toBe(true);
  });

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

describe("動く理由", () => {
  it("理由が無い時は1行目でなしと分かり、どの日の要約かも分かる", () => {
    expect(reasonLines(reasonsOf({}), "12/23 火曜の要約")[0]).toBe(
      "**動く理由：なし**（12/23 火曜の要約）",
    );
  });

  it("異常と、今日の計画と今日の点検を数えて並べる", () => {
    const lines = reasonLines(
      reasonsOf({
        overdue: ["12/20：版の検証"],
        monitorOpen: [12],
        failedRuns: ["deploy.yml（release、https://example.com/run）"],
        errors: ["監視の Issue を読めない"],
        todayPlan: ["12/23：L-42"],
        rolesDue: ["利用者目線：画面を通す"],
      }),
      "12/23 火曜の要約",
    );
    expect(lines[0]).toBe("**動く理由：あり（6件）**（12/23 火曜の要約）");
    expect(lines).toContain("- 計画の着手漏れ：12/20：版の検証");
    expect(lines).toContain("- 監視の Issue が開いている：#12");
    expect(lines).toContain(
      "- 確かめが落ちている：deploy.yml（release、https://example.com/run）",
    );
    expect(lines).toContain("- 今日の点検：利用者目線：画面を通す");
  });
});

describe("スプリントの書き漏れ", () => {
  it("漏れがある時だけ、動く理由に1行で出す", () => {
    expect(
      reasonsOf({ missingSprints: ["12/28 昼 の目標", "12/28 昼 の振り返り"] }),
    ).toEqual([
      "スプリントの書き漏れ：12/28 昼 の目標、12/28 昼 の振り返り。後から作らず、漏れたことを次の振り返りに書く",
    ]);
    expect(reasonsOf({ missingSprints: [] })).toEqual([]);
  });
});

describe("動く理由に数える点検", () => {
  it("毎日の点検は除き、曜日と月の点検だけを返せる", () => {
    const roles = [
      "## 役割と点検",
      "",
      "| 役割 | 受け持つこと | 見ること | 時機 | 結果を残す場所 | 定期 |",
      "| --- | --- | --- | --- | --- | --- |",
      "| 運用 | 画面を保つ | 監視 | 毎日 | 作業記録 | 毎日 |",
      "| 利用者目線 | 画面を通す | 画面 | 毎週 | 作業記録 | 毎週火曜 |",
    ].join("\n");
    const tuesday = { year: 2026, month: 12, day: 22, weekday: 2 };
    expect(rolesDueToday(roles, tuesday)).toHaveLength(2);
    expect(rolesDueToday(roles, tuesday, { includeDaily: false })).toEqual([
      "利用者目線：画面を通す",
    ]);
  });
});

describe("日次レポートの報告", () => {
  it("前の日に活動があった朝は、マネージャーの報告を動く理由に足す", () => {
    expect(reasonsOf({ dailyReportDay: "2026-12-22" })).toEqual([
      "日次レポート：2026-12-22 の分がある。マネージャーが reports ブランチの daily-report.md をそのままオーナーに届ける",
    ]);
    expect(reasonsOf({})).toEqual([]);
  });
});
