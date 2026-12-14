import {
  compareFeatures,
  featuresInPage,
  featuresInReleaseNotes,
  versionInPage,
  versionInReleaseNotes,
} from "./check-release-info.mjs";

describe("featuresInReleaseNotes", () => {
  it("最初の「入っている機能」の節の太字の名前だけを取り出す", () => {
    const markdown = [
      "## 実証版 第2版",
      "### 入っている機能",
      "- **打刻**：出勤と退勤",
      "  - **補足**：入れ子は数えない",
      "- **勤務表**：日ごとの計算",
      "### 範囲の外",
      "- **給与**：金額の計算",
      "## 実証版 第1版",
      "### 入っている機能",
      "- **古い機能**：前の版",
    ].join("\n");
    expect(featuresInReleaseNotes(markdown)).toEqual(["打刻", "勤務表"]);
  });

  it("節が無ければ空", () => {
    expect(featuresInReleaseNotes("# リリースノート")).toEqual([]);
  });
});

describe("compareFeatures", () => {
  it("片方にしか無い名前を返す", () => {
    const page = featuresInPage(
      '<article data-feature="打刻"></article><article data-feature="印"></article>',
    );
    expect(compareFeatures(["打刻", "勤務表"], page)).toEqual({
      missingInPage: ["勤務表"],
      missingInNotes: ["印"],
    });
  });

  it("同じなら空", () => {
    expect(compareFeatures(["打刻"], ["打刻"])).toEqual({
      missingInPage: [],
      missingInNotes: [],
    });
  });
});

describe("versionInReleaseNotes", () => {
  it("最初の「版」の値を取り出す", () => {
    const markdown = [
      "## 実証版 第2版",
      "- **版**：0.2.0",
      "## 実証版 第1版",
      "- **版**：0.1.0",
    ].join("\n");
    expect(versionInReleaseNotes(markdown)).toBe("0.2.0");
  });

  it("無ければ undefined", () => {
    expect(versionInReleaseNotes("# リリースノート")).toBeUndefined();
  });
});

describe("versionInPage", () => {
  it("最初の data-version の値を取り出す", () => {
    expect(
      versionInPage('<p>版 <span data-version="0.1.0">0.1.0</span></p>'),
    ).toBe("0.1.0");
  });

  it("無ければ undefined", () => {
    expect(versionInPage("<p></p>")).toBeUndefined();
  });
});
