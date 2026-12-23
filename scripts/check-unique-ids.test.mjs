import { duplicateIds, targets } from "./check-unique-ids.mjs";

describe("duplicateIds", () => {
  const matrix = targets.find(({ path }) => path.endsWith("legal-matrix.md"));

  it("D-036 同じ番号が2つ以上の行にある時だけ、その番号を返す", () => {
    const rows = [
      "| L-01 | 第32条 | 週40時間 | C-01 | AC-C01 | 設計で対応 | 2026-12-13 | S-01 |",
      "| L-02 | 第41条 | 管理監督者 | - | AC-X01 | 後に回す | 2026-12-13 | S-01 |",
    ];
    expect(duplicateIds(rows.join("\n"), matrix.pattern)).toEqual([]);
    expect(
      duplicateIds(
        [
          ...rows,
          "| L-02 | 第36条 | 有効期間 | F-12 | AC-F28 | 設計で対応 | 2026-12-22 | S-01 |",
        ].join("\n"),
        matrix.pattern,
      ),
    ).toEqual(["L-02"]);
  });

  it("D-036 課題は、課題の一覧の行だけを数え、要件と課題の対応の表の同じ番号は重なりにしない", () => {
    const personas = targets.find(({ path }) => path.endsWith("personas.md"));
    const markdown = [
      "| U-01 | P-01 経営者 | 法令違反が心配 |",
      "| U-01 | C-01 | なし |",
    ].join("\n");
    expect(duplicateIds(markdown, personas.pattern)).toEqual([]);
  });
});
