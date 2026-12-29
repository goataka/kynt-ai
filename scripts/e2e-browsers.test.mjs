import { describe, expect, it } from "vitest";
import config from "../playwright.config.ts";
import { browsersFor, projectsOf } from "./e2e-browsers.mjs";

describe("画面の自動確認の台ごとに要るブラウザ", () => {
  it("一覧の試験から、入れ子の中も含めてプロジェクトの名前を集める", () => {
    const spec = (...names) => ({
      tests: names.map((projectName) => ({ projectName })),
    });
    const report = {
      suites: [
        { specs: [spec("パソコン")], suites: [{ specs: [spec("Safari")] }] },
        { suites: [{ suites: [{ specs: [spec("iPhone", "パソコン")] }] }] },
      ],
    };
    expect([...projectsOf(report)]).toEqual(["パソコン", "Safari", "iPhone"]);
  });

  it("Chrome だけの台では何も入れず、使うブラウザだけを入れる。知らない名前は、どちらも入れる", () => {
    expect(browsersFor(["パソコン", "スマートフォン"])).toEqual([]);
    expect(browsersFor(["パソコン", "Firefox"])).toEqual(["firefox"]);
    expect(browsersFor(["iPhone"])).toEqual(["webkit"]);
    expect(
      browsersFor([
        "Safari（影響するユースケース）",
        "Firefox（影響するユースケース）",
      ]),
    ).toEqual(["firefox", "webkit"]);
    expect(browsersFor(["新しい端末"])).toEqual(["firefox", "webkit"]);
  });

  it("設定にあるプロジェクトの、実際に使うブラウザと合う", () => {
    for (const { name, use } of config.projects) {
      const installed =
        use.channel === "chrome" ? [] : [use.defaultBrowserType];
      expect(browsersFor([name]), name).toEqual(installed);
    }
  });
});
