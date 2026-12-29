import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  buildBody,
  parseNote,
  recordTimes,
  stepLabels,
} from "./build-pr-body.mjs";
import { stepLines } from "./check-pr-record.mjs";
import { bodyProblems } from "./check-pr-body.mjs";

const template = readFileSync(".github/pull_request_template.md", "utf8");
const records = recordTimes(
  "## 2026-12-26\n\n- 12:14 AI、UI/UX デザイン：直した\n",
  "| 日付 | 開始 | 終了 |\n| --- | --- | --- |\n| 2026-12-26 | 12:13 | 12:14 | 直す |",
);
const note = (head) =>
  `${head}\n---\n## Before\n\n前\n\n## After\n\n後\n\n## How\n\n変えた`;

describe("PRの本文を組み立てる", () => {
  it("メモの頭の値と、後ろの本文を分ける", () => {
    const { fields, prose } = parseNote(note("種類：機能\nS1：P-03"));
    expect(fields.get("種類")).toBe("機能");
    expect(fields.get("S1")).toBe("P-03");
    expect(prose.startsWith("## Before")).toBe(true);
  });

  it("手順の決まり文句はひな形から取る", () => {
    expect(stepLabels(template).get("S3")).toMatch(
      /^S3 受け入れ基準の番号を付けたテスト/,
    );
  });

  it("S7 と S13 は、追記のファイルとコミットの時刻から埋める", () => {
    const body = buildBody({
      note: note("種類：機能\n着手：12:13:34"),
      template,
      branch: "feat/x",
      records,
      firstCommit: "12:15:02",
    });
    const steps = stepLines(body);
    expect(steps.get("S7").evidence).toBe(
      "docs/changes/feat-x.work-log.md と .usage-log.md の 2026-12-26 12:14 の行",
    );
    expect(steps.get("S13").evidence).toBe(
      "2026-12-26 12:13:34 にスレッドで報告（最初のコミットは 12:15:02）",
    );
  });

  it("#578、#589 日付をまたいだ記録は、S7 に日付ごとの時刻を書く。S13 の日付は最初の日", () => {
    const crossing = recordTimes(
      "## 2026-12-26\n\n- 13:54 AI、作成：始めた\n- 13:59 AI、作成：止まった\n\n## 2026-12-29\n\n- 15:07 AI、作成：直した\n",
      "| 日付 | 開始 | 終了 |\n| --- | --- | --- |\n| 2026-12-29 | 15:03 | 15:08 | 直す |",
    );
    expect(crossing).toEqual({
      date: "2026-12-26",
      rows: "2026-12-26 13:54、13:59 と 2026-12-29 15:07、15:08",
    });
  });

  it("したかどうかの手順は、メモに無ければ空欄のままにし、確かめで止まる（D-076）", () => {
    const body = buildBody({
      note: note("種類：機能\n着手：12:13:34"),
      template,
      branch: "feat/x",
      records,
      firstCommit: "12:15:02",
    });
    const steps = stepLines(body);
    for (const id of ["S1", "S2", "S3", "S4", "S5", "S6"]) {
      expect(steps.get(id).evidence, id).toBe("（根拠を書く）");
    }
    const found = bodyProblems({ body, prFiles: ["src/ui/App.tsx"] });
    for (const id of ["S1", "S2", "S3", "S4", "S5", "S6"]) {
      expect(found).toContain(`${id}：根拠が書いてありません`);
    }
  });

  it("メモに書いた根拠はそのまま使う", () => {
    const body = buildBody({
      note: note("種類：文書\nS5：画面は変えない\nS6：無い"),
      template,
      branch: "docs/x",
      records,
      firstCommit: undefined,
    });
    const steps = stepLines(body);
    expect(steps.get("S5").evidence).toBe("画面は変えない");
    expect(steps.get("S6").evidence).toBe("無い");
    expect(steps.has("S13")).toBe(false);
  });
});
