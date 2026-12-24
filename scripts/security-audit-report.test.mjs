import { buildReport, toResult } from "./security-audit-report.mjs";

describe("toResult", () => {
  it("全部が成功なら満たす、1つでも失敗なら満たさない", () => {
    expect(toResult("success", "success")).toBe("満たす");
    expect(toResult("success", "failure")).toBe("満たさない");
  });

  it("動かなかったものは確かめられない", () => {
    expect(toResult("skipped")).toBe("確かめられない");
    expect(toResult(undefined)).toBe("確かめられない");
  });
});

describe("buildReport", () => {
  it("監査の記録の形で、項目ごとの結果を出す", () => {
    const report = buildReport(
      {
        SEC01_FILES: "success",
        SEC01_TEXT: "success",
        SEC05: "failure",
        GITHUB_SHA: "abc",
      },
      new Date("2027-01-01T00:23:00Z"),
    );
    expect(report).toContain("# 2027-01-01 情報セキュリティの確認（自動）");
    expect(report).toContain("- 対象の版：abc");
    expect(report).toContain("| SEC-01 | 満たす |");
    expect(report).toContain("| SEC-05 | 満たさない |");
    expect(report).toContain("| SEC-08 | 確かめられない |");
  });

  it("SEC-08 は、GitHub の設定の確かめの結果を写す", () => {
    const report = buildReport(
      { SEC08_RESULT: "満たす", SEC08_NOTE: "secret scanning：有効" },
      new Date("2027-01-01T00:23:00Z"),
    );
    expect(report).toContain("| SEC-08 | 満たす | secret scanning：有効 |");
  });
});
