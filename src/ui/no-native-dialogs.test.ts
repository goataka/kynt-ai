import { describe, expect, it } from "vitest";

// window.confirm などは、ブラウザや自動操作で黙って閉じられ、押しても何も起きないように見える。
// 確かめは画面の中で行う。不具合 D-022 の再発防止
const sources = import.meta.glob<string>(
  ["../**/*.ts", "../**/*.tsx", "!../**/*.test.*"],
  {
    query: "?raw",
    import: "default",
    eager: true,
  },
);

describe("ブラウザの確かめの窓を使わない", () => {
  it("AC-K59 画面のコードに window.confirm、window.alert、window.prompt が無い", () => {
    const found = Object.entries(sources)
      .filter(([, text]) => /\bwindow\.(confirm|alert|prompt)\s*\(/.test(text))
      .map(([path]) => path);
    expect(found).toEqual([]);
    expect(Object.keys(sources).length).toBeGreaterThan(10);
  });
});
