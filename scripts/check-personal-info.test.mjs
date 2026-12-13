import { findPersonalInfo, isAllowedEmail } from "./check-personal-info.mjs";

// テストの文字列そのものが検出に掛からないよう、分けて書いてつなぐ
const at = "@";

describe("findPersonalInfo", () => {
  it("実在しうるメールアドレスを見つける", () => {
    const text = `連絡先は sato${at}corp-sample.co.jp です`;
    expect(findPersonalInfo(text)).toEqual([
      { line: 1, kind: "メールアドレス", match: `sato${at}corp-sample.co.jp` },
    ]);
  });

  it("予約された名前と GitHub の noreply は見逃す", () => {
    const text = [
      `user${at}example.com`,
      `staff${at}mail.example.jp`,
      `a${at}host.invalid`,
      `1+bot${at}users.noreply.github.com`,
      "@secretlint/secretlint-rule-preset-recommend",
    ].join("\n");
    expect(findPersonalInfo(text)).toEqual([]);
  });

  it("電話番号を見つける", () => {
    const text = [
      "0" + "3-1234-5678",
      "x " + "09" + "012345678 y",
      "+81 " + "90-1234-5678",
    ].join("\n");
    expect(
      findPersonalInfo(text).map((finding) => [finding.line, finding.kind]),
    ).toEqual([
      [1, "電話番号"],
      [2, "電話番号"],
      [3, "電話番号"],
    ]);
  });

  it("日付、時刻、番号のような文字列は電話番号にしない", () => {
    const text = [
      "2026-12-13",
      "09:00-18:00",
      "AC-B05",
      "E001",
      "0-0-0",
      "v7.0.1",
    ].join("\n");
    expect(findPersonalInfo(text)).toEqual([]);
  });
});

describe("isAllowedEmail", () => {
  it("例示のドメインの見せかけを許さない", () => {
    expect(isAllowedEmail(`a${at}example.com.evil.jp`)).toBe(false);
    expect(isAllowedEmail(`a${at}notexample.com`)).toBe(false);
  });
});
