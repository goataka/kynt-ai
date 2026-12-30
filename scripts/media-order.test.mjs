import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { deadMediaRules } from "./media-order.mjs";

const media = "@media (max-width: 600px) { .a dd, .b { font-size: 1px; } }";

describe("画面の幅で変える決まりの順番（D-090）", () => {
  it("後にある同じ選び方の決まりに負ける時に見つける", () => {
    const [found] = deadMediaRules(
      `${media}\n/* { */ .a dd { font-size: 2px }`,
    );
    expect(found).toContain(".a dd の font-size");
    // まとめて書く名前（padding）は、向きごとの名前（padding-top）にも勝つ
    expect(
      deadMediaRules(
        "@media print { .a { padding-top: 0; } } .a { padding: 1px; }",
      ),
    ).toHaveLength(1);
  });

  it.each([
    ["基本の決まりが前にある", `.a dd { font-size: 2px } ${media}`],
    ["選び方が違う", `${media} .a:not(.x, .b) dd { font-size: 2px }`],
    ["名前が違う", `${media} .a dd { color: red }`],
    [
      "後の決まりも @media の中",
      `${media} @media (min-width: 601px) { .b { font-size: 3px } }`,
    ],
    [
      "向きごとの名前は、前のまとめて書く名前を全部は消さない",
      "@media print { .a { padding: 0; } } .a { padding-top: 1px; }",
    ],
  ])("%s時は見つけない", (_, css) => {
    expect(deadMediaRules(css)).toEqual([]);
  });

  it.each([
    "src/ui/styles.css",
    "public/brand.css",
    "public/about/about.css",
    "public/manual/manual.css",
  ])("%s に、効かない決まりが無い", (path) => {
    expect(deadMediaRules(readFileSync(path, "utf8"))).toEqual([]);
  });
});
