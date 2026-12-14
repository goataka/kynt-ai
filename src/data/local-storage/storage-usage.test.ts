import {
  storageLimitCharacters,
  storageUsageRatio,
  usedCharacters,
} from "./storage-usage";

describe("保存の容量の使い方", () => {
  beforeEach(() => localStorage.clear());

  it("AC-K19 キーと値の文字数を、ほかのページの分も合わせて数える", () => {
    localStorage.setItem("kynt-ai:v3:punches", "12345");
    localStorage.setItem("other", "ab");
    expect(usedCharacters(localStorage)).toBe(18 + 5 + 5 + 2);
  });

  it("AC-K19 上限の目安に対する割合を返す", () => {
    localStorage.setItem("k", "x".repeat(storageLimitCharacters / 2 - 1));
    expect(storageUsageRatio(localStorage)).toBe(0.5);
  });

  it("AC-K19 読めない時は undefined", () => {
    const broken = {
      get length(): number {
        throw new Error("読めない");
      },
    } as unknown as Storage;
    expect(storageUsageRatio(broken)).toBeUndefined();
  });
});
