import { describe, expect, it } from "vitest";
import {
  addHistoryEntries,
  addReleaseNotes,
  addWorkLogLines,
  collectedLines,
  isRecordOnlyChangeFile,
  kindOfChangeFile,
  logChangeProblems,
  nextVersionDraft,
  parseReleaseChange,
  releaseChangeProblems,
  usageRows,
  workLogEntries,
} from "./changes.mjs";
import {
  isRecordOnlyFile,
  missingRecordFiles,
} from "kynt-ai-team/scripts/check-pr-record.mjs";

const release = `---
date: 2026-12-25
---

## リリースノート

- **シフトのまとめ入れ**：曜日ごとに入れられる

## 更新の履歴

次の版に向けて、シフトを曜日ごとに入れられるようにしました。試すなら、E003
でログインし、「シフト」を開きます。
`;

describe("PRごとの追記（docs/changes/）", () => {
  it("名前の終わりで、リリース、作業記録、使用量の記録を分け、README と下のフォルダは追記に数えない", () => {
    expect(kindOfChangeFile("docs/changes/feat-a.md")).toBe("release");
    expect(kindOfChangeFile("docs/changes/feat-a.work-log.md")).toBe(
      "work-log",
    );
    expect(kindOfChangeFile("docs/changes/feat-a.usage-log.md")).toBe(
      "usage-log",
    );
    expect(kindOfChangeFile("docs/changes/README.md")).toBeUndefined();
    expect(kindOfChangeFile("docs/changes/x/a.md")).toBeUndefined();
    expect(kindOfChangeFile("docs/release-notes.md")).toBeUndefined();
    expect(isRecordOnlyChangeFile("docs/changes/feat-a.work-log.md")).toBe(
      true,
    );
    expect(isRecordOnlyChangeFile("docs/changes/feat-a.md")).toBe(false);
  });

  it("リリースの追記から、日付とリリースノートの行と更新の履歴の文を読む", () => {
    expect(parseReleaseChange(release)).toEqual({
      date: "2026-12-25",
      notes: ["- **シフトのまとめ入れ**：曜日ごとに入れられる"],
      history:
        "次の版に向けて、シフトを曜日ごとに入れられるようにしました。試すなら、E003でログインし、「シフト」を開きます。",
    });
  });

  it("日付が無い、今日より後、行の形が違う、試すときの番号が無い追記を落とす", () => {
    expect(releaseChangeProblems(release, "2026-12-25")).toEqual([]);
    expect(releaseChangeProblems(release, "2026-12-24")).toEqual([
      "date（2026-12-25）が今日（2026-12-24）より後です",
    ]);
    const bad = release
      .replace("date: 2026-12-25\n", "")
      .replace("- **シフトのまとめ入れ**：", "- シフト：")
      .replace("試すなら、E003", "");
    expect(releaseChangeProblems(bad, "2026-12-25")).toHaveLength(3);
  });

  it("作業記録の追記を、日付の節の終わりに時刻の順で足し、無い日付は見出しを作る", () => {
    const workLog =
      "# 作業記録\n\n## 2026-12-24\n\n- 23:00 前の日\n\n## 2026-12-25\n\n- 09:00 朝\n";
    const entries = [
      ...workLogEntries("## 2026-12-25\n\n- 14:30 午後\n- 10:00 午前\n"),
      ...workLogEntries("## 2026-12-26\n\n- 08:00 次の日\n"),
    ];
    expect(addWorkLogLines(workLog, entries)).toBe(
      "# 作業記録\n\n## 2026-12-24\n\n- 23:00 前の日\n\n## 2026-12-25\n\n- 09:00 朝\n- 10:00 午前\n- 14:30 午後\n\n## 2026-12-26\n\n- 08:00 次の日\n",
    );
  });

  it("前の日の節にも、次の見出しの前に足す", () => {
    const workLog =
      "## 2026-12-24\n\n- 23:00 a\n\n## 2026-12-25\n\n- 09:00 b\n";
    expect(
      addWorkLogLines(workLog, [{ date: "2026-12-24", line: "- 23:30 c" }]),
    ).toBe(
      "## 2026-12-24\n\n- 23:00 a\n- 23:30 c\n\n## 2026-12-25\n\n- 09:00 b\n",
    );
  });

  it("リリースノートの「次の版で変えたこと」の終わりに足し、次の節は崩さない", () => {
    const notes =
      "## 次の版（準備中）\n\n### 次の版で変えたこと\n\n- **前**：前の行\n\n## 実証版 第8版\n";
    expect(addReleaseNotes(notes, ["- **後**：足した行"])).toBe(
      "## 次の版（準備中）\n\n### 次の版で変えたこと\n\n- **前**：前の行\n- **後**：足した行\n\n## 実証版 第8版\n",
    );
  });

  it("更新の履歴に、日付と文の項目を日付の順に足し、文の < と & は文字のまま見せる", () => {
    const page =
      '<h2 id="history-heading">更新の履歴</h2>\n          <dl class="history">\n            <div>\n              <dt>2026年12月24日</dt>\n              <dd>前</dd>\n            </div>\n          </dl>\n';
    const result = addHistoryEntries(page, [
      { date: "2026-12-25", text: "a < b & c" },
    ]);
    expect(result).toContain(
      "<dt>2026年12月25日</dt>\n              <dd>\n                a &lt; b &amp; c\n              </dd>",
    );
    expect(result.indexOf("2026年12月25日")).toBeGreaterThan(
      result.indexOf("2026年12月24日"),
    );
    // 先に書いてある項目より前の日の追記は、その前に入る。同じ日なら後ろに入る
    const sorted = addHistoryEntries(page, [
      { date: "2026-12-24", text: "同じ日" },
      { date: "2026-12-23", text: "前の日" },
    ]);
    const orderOf = (text) => sorted.indexOf(text);
    expect(orderOf("前の日")).toBeLessThan(orderOf("<dd>前</dd>"));
    expect(orderOf("<dd>前</dd>")).toBeLessThan(orderOf("同じ日"));
    expect(sorted.match(/<div>/g)).toHaveLength(3);
  });

  it("使用量の記録の追記から、表の行だけを読む", () => {
    expect(
      usageRows(
        "| 日 | 始め |\n| --- | --- |\n| 2026-12-25 | 14:00 | 14:10 | 作業 |\n",
      ),
    ).toEqual(["| 2026-12-25 | 14:00 | 14:10 | 作業 |"]);
  });

  it("作業記録と使用量の記録は、元のファイルか追記のどちらかに行があればよく、追記は記録だけのファイルに数える", () => {
    expect(
      missingRecordFiles([
        "docs/changes/feat-a.work-log.md",
        "docs/changes/feat-a.usage-log.md",
      ]),
    ).toEqual([]);
    expect(missingRecordFiles(["docs/records/work-log.md"])).toEqual([
      "docs/records/usage-log.md",
    ]);
    expect(isRecordOnlyFile("docs/changes/feat-a.usage-log.md")).toBe(true);
    expect(isRecordOnlyFile("docs/changes/feat-a.md")).toBe(false);
  });
  it("次の版に入るリリースノートの行を、書いた日の順に並べ、記録の追記は入れない", () => {
    const change = (date, note) =>
      `---\ndate: ${date}\n---\n\n# 追記\n\n## リリースノート\n\n- ${note}\n`;
    expect(
      nextVersionDraft([
        { path: "docs/changes/feat-a.md", text: change("2026-12-29", "後") },
        { path: "docs/changes/feat-b.md", text: change("2026-12-26", "先") },
        { path: "docs/changes/feat-a.work-log.md", text: "- 10:00 AI：記録" },
      ]),
    ).toBe(
      "# 次の版の下書き（追記 2件、リリースノート 2行）\n\n## 2026-12-26\n\n- 先\n\n## 2026-12-29\n\n- 後",
    );
  });

  describe("作業記録と使用量の記録の追記の形", () => {
    const usageHead =
      "# 使用量\n\n| 日付 | 開始 | 終了 |\n| --- | --- | --- |\n";

    it("見出しと時刻の行だけの作業記録の追記と、表の行だけの使用量の追記は通る", () => {
      expect(
        logChangeProblems(
          "work-log",
          "# 追記\n\n## 2026-12-25\n\n- 14:28 AI、開発：した\n",
        ),
      ).toEqual([]);
      expect(
        logChangeProblems(
          "usage-log",
          `${usageHead}| 2026-12-25 | 14:25 | 14:28 |\n`,
        ),
      ).toEqual([]);
    });

    it("日付の見出しの無い作業記録の追記を落とす", () => {
      const problems = logChangeProblems(
        "work-log",
        "# 追記\n\n- 14:28 AI、開発：した\n",
      );
      expect(problems[0]).toMatch(/3 行目が読めません/);
      expect(problems.at(-1)).toMatch(/読める行がありません/);
    });

    it("時刻の形が違う行を落とす", () => {
      for (const line of ["-  14:28 した", "- 1428 した", "14:28 した"])
        expect(
          logChangeProblems(
            "work-log",
            `## 2026-12-25\n\n- 09:00 前\n${line}\n`,
          ),
        ).toEqual([expect.stringMatching(/4 行目が読めません/)]);
    });

    it("読めない使用量の行と、読める行が無い追記を落とす", () => {
      expect(
        logChangeProblems(
          "usage-log",
          `${usageHead}| 2026/12/25 | 14:25 | 14:28 |\n`,
        ),
      ).toEqual([
        expect.stringMatching(/5 行目が読めません/),
        expect.stringMatching(/読める行がありません/),
      ]);
      expect(logChangeProblems("usage-log", usageHead)).toEqual([
        expect.stringMatching(/読める行がありません/),
      ]);
    });

    it("消した追記の確かめには、見出しと表の見出しを除くすべての行を使う", () => {
      expect(
        collectedLines(
          "work-log",
          "# 追記\n\n## 2026-12-25\n\n- 14:28 した\n- 1428 形違い\n",
        ),
      ).toEqual(["- 14:28 した", "- 1428 形違い"]);
      expect(
        collectedLines("usage-log", `${usageHead}| 2026/12/25 | 14:25 |\n`),
      ).toEqual(["| 2026/12/25 | 14:25 |"]);
    });
  });
});
