import {
  previewKeyPrefix,
  releaseKeyPrefix,
  scopedStorage,
} from "./browser-storage";
import {
  storageLimitCharacters,
  storageUsageRatio,
  usedCharacters,
} from "./storage-usage";

describe("保存の容量の使い方", () => {
  beforeEach(() => localStorage.clear());

  it("AC-K19 キーと値の文字数を数える", () => {
    localStorage.setItem("kynt-ai:v3:punches", "12345");
    localStorage.setItem("other", "ab");
    expect(usedCharacters(localStorage)).toBe(18 + 5 + 5 + 2);
  });

  it("AC-K19 AC-K24 NF-13 画面に渡す保存先では、この版の接頭辞のキーだけを数える。確認用の版とほかのページの値は読まない", () => {
    localStorage.setItem("kynt-ai:v3:punches", "12345");
    localStorage.setItem("kynt-ai-preview:v3:punches", "1234567890");
    localStorage.setItem("other", "ab");
    expect(usedCharacters(scopedStorage(localStorage, releaseKeyPrefix))).toBe(
      "v3:punches".length + 5,
    );
    expect(usedCharacters(scopedStorage(localStorage, previewKeyPrefix))).toBe(
      "v3:punches".length + 10,
    );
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
