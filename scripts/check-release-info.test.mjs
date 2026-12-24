import {
  historyDateProblems,
  todayInJapan,
  mergedHistoryProblems,
  compareFeatures,
  entriesWithoutTrySteps,
  historyEntriesInPage,
  featuresInPage,
  featuresInReleaseNotes,
  versionInPage,
  versionInReleaseNotes,
  releasesInNotes,
  releasesInPage,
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

describe("試すときの番号（D-039）", () => {
  const page = [
    "<dl>",
    "<div><dt>2026年12月22日</dt><dd>古い項目は見ない。</dd></div>",
    "<div><dt>2026年12月23日</dt><dd>足しました。試すなら、E002",
    "  でログインし、「従業員」から。</dd></div>",
    "<div><dt>2026年12月23日</dt><dd>足しました。</dd></div>",
    "<div><dt>2026年12月23日</dt><dd>実証版第5版（0.5.0）を公開しました。</dd></div>",
    "</dl>",
  ].join("\n");

  it("更新の履歴の日付と文を取り出す", () => {
    expect(historyEntriesInPage(page).map((e) => e.date)).toEqual([
      "2026-12-22",
      "2026-12-23",
      "2026-12-23",
      "2026-12-23",
    ]);
  });

  it("2026-12-23 以後で、試すときの番号の無い項目だけを返す。版の知らせは除く", () => {
    expect(
      entriesWithoutTrySteps(historyEntriesInPage(page)).map((e) => e.text),
    ).toEqual(["足しました。"]);
  });
});

describe("つながった更新の履歴（D-043）", () => {
  const page = (items) =>
    `<h2 id="history-heading">更新の履歴</h2><dl>${items}</dl>`;
  const item = (text) => `<div><dt>2026年12月23日</dt><dd>${text}</dd></div>`;

  it("項目ごとに分かれていれば問題なし", () => {
    expect(
      mergedHistoryProblems(
        page(
          item(
            "次の版に向けて、Aを足しました。試すなら、E002 でログインします。",
          ) +
            item(
              "次の版に向けて、Bを足しました。試すなら、E004 でログインします。",
            ),
        ),
      ),
    ).toEqual([]);
  });

  it("2つの文が1つの項目につながると見つける", () => {
    expect(
      mergedHistoryProblems(
        page(
          item(
            "次の版に向けて、Aを足しました。試すなら、E002 でログインします。次の版に向けて、Bを足しました。試すなら、E004 でログインします。",
          ),
        ),
      ),
    ).toHaveLength(1);
  });

  it("1つの <div> に <dt> が2つあると見つける", () => {
    expect(
      mergedHistoryProblems(
        page(
          "<div><dt>2026年12月23日</dt><dd>A</dd><dt>2026年12月23日</dt><dd>B</dd></div>",
        ),
      ),
    ).toHaveLength(1);
  });
});

describe("更新の履歴の日付（RT-02）", () => {
  const entry = (date) => ({ date, text: "入れました。" });

  it("古い順で、今日より後でなければ通る", () => {
    expect(
      historyDateProblems(
        [entry("2026-12-23"), entry("2026-12-23"), entry("2026-12-24")],
        "2026-12-24",
      ),
    ).toEqual([]);
  });

  it("前の項目より前の日付と、今日より後の日付を見つける", () => {
    expect(
      historyDateProblems(
        [entry("2026-12-23"), entry("2026-12-22"), entry("2026-12-25")],
        "2026-12-24",
      ),
    ).toEqual([
      "2026-12-22 の「入れました。…」が前の項目（2026-12-23）より前",
      "2026-12-25 の「入れました。…」が今日（2026-12-24）より後",
    ]);
  });

  it("日本時間の今日を出す", () => {
    expect(todayInJapan(Date.parse("2026-12-23T15:00:00Z"))).toBe("2026-12-24");
    expect(todayInJapan(Date.parse("2026-12-23T14:59:00Z"))).toBe("2026-12-23");
  });
});

describe("版ごとの変化", () => {
  it("リリースノートの版と次の版を読み、ページの data-release と比べられる", () => {
    const notes = [
      "## 次の版（準備中）",
      "## 実証版 第2版",
      "### 第2版で足したこと",
      "## 実証版 第1版",
    ].join("\n");
    expect(releasesInNotes(notes)).toEqual(["次の版", "第2版", "第1版"]);
    const page =
      '<div data-release="第2版"></div><div data-release="第1版"></div>';
    expect(releasesInPage(page)).toEqual(["第2版", "第1版"]);
    expect(
      compareFeatures(releasesInNotes(notes), releasesInPage(page))
        .missingInPage,
    ).toEqual(["次の版"]);
  });
});
