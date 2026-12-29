import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  sentStepName,
  setupFileTest,
} from "kynt-ai-team/scripts/check-pr-record.mjs";
import { describe, expect, it } from "vitest";
import { teamPinOf } from "./release-record.mjs";

const team = "node_modules/kynt-ai-team/scripts";
const read = (path) => readFileSync(path, "utf8");

describe("kynt-ai-team のスクリプトを使う形", () => {
  it("版はコミットで固定する。枝やタグの名前では、中身が知らない間に変わる", () => {
    expect(teamPinOf(read("package.json"))).toMatch(
      /^github:goataka\/kynt-ai-team#[0-9a-f]{40}$/,
    );
  });

  it("node_modules のリンクから動かしても、確かめが動いて誤りで落ちる", () => {
    const dir = mkdtempSync(join(tmpdir(), "team-scripts-"));
    try {
      const file = join(dir, "a.md");
      writeFileSync(file, `連絡先は ${"someone"}@${"corp.co.jp"}\n`);
      const { status } = spawnSync(process.execPath, [
        join(team, "check-personal-info.mjs"),
        file,
      ]);
      expect(status).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("同じ名前のスクリプトを、こちらに置かない。決まりを1か所だけにするため。どの道具も使う exec-buffer は除く", () => {
    const shared = new Set(readdirSync(team));
    expect(
      readdirSync("scripts").filter(
        (name) =>
          name.endsWith(".mjs") &&
          !name.startsWith("exec-buffer.") &&
          shared.has(name),
      ),
    ).toEqual([]);
  });

  it("公開の判定が読み込むスクリプトは、どれも「確かめの仕組みのファイル」に数える", () => {
    const isSetup = setupFileTest("goataka/kynt-ai");
    const seen = new Set();
    const visit = (path) => {
      if (seen.has(path)) return;
      seen.add(path);
      for (const [, name] of read(path).matchAll(/from "\.\/([\w-]+\.mjs)"/g))
        visit(`scripts/${name}`);
    };
    visit("scripts/release-criteria.mjs");
    expect(seen.size).toBeGreaterThan(5);
    expect([...seen].filter((path) => !isSetup(path))).toEqual([]);
    expect(isSetup(".github/actions/team-scripts/action.yml")).toBe(true);
  });

  it("意思決定の記録は、0055 からは kynt-ai-team に置く。こちらに足すと、番号と置き場所が2つに分かれる", () => {
    const numbers = readdirSync("docs/records/decisions")
      .map((name) => /^(\d{4})-/.exec(name)?.[1])
      .filter(Boolean)
      .map(Number);
    expect(numbers).toHaveLength(53);
    expect(Math.max(...numbers)).toBe(54);
  });

  it("PRのひな形は、kynt-ai-team の試験が使う写しと同じ。片方だけを変えると、本文の道具が合わなくなる", () => {
    expect(read(".github/pull_request_template.md")).toBe(
      read(join(team, "fixtures/product-pull-request-template.md")),
    );
  });

  it("着手の知らせの、送れた時だけ動く手順の名前は、着手の時刻の確かめ（S13）が探す名前と同じ", () => {
    expect(read(".github/workflows/notice.yml")).toContain(
      `- name: ${sentStepName}\n        if: steps.slack.outputs.sent == 'true'`,
    );
  });
});
