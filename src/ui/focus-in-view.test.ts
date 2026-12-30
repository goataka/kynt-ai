import { describe, expect, it } from "vitest";
import { shiftAway } from "./focus-in-view";

const box = (top: number, left = 0) => ({
  top,
  bottom: top + 44,
  left,
  right: left + 120,
});
const anywhere = { min: -1000, max: 1000 };

describe("AC-K104 押した所に、確かめのボタンを来させない", () => {
  it("押した所に無ければ、送らない", () => {
    expect(shiftAway({ x: 50, y: 300 }, [box(100)], anywhere)).toBe(0);
    // 縦が同じでも、横に離れていれば送らない
    expect(shiftAway({ x: 50, y: 300 }, [box(280, 200)], anywhere)).toBe(0);
  });

  it("押した所にある時は、近い方へ、少しの余裕を持って外す", () => {
    // ボタンの上の端の近くを押した：ボタンを下へ動かす
    expect(shiftAway({ x: 50, y: 285 }, [box(280)], anywhere)).toBe(-17);
    // 下の端の近くを押した：ボタンを上へ動かす
    expect(shiftAway({ x: 50, y: 320 }, [box(280)], anywhere)).toBe(16);
  });

  it("端まで送れない時は、反対の方へ外す", () => {
    expect(
      shiftAway({ x: 50, y: 285 }, [box(280)], { min: -5, max: 1000 }),
    ).toBe(51);
  });

  it("上にも下にも送れない時は、外せないことが分かる", () => {
    const fixed = { min: 0, max: 0 };
    expect(shiftAway({ x: 50, y: 300 }, [box(280)], fixed)).toBeUndefined();
    // 下に余白を足せば外せる
    expect(
      shiftAway({ x: 50, y: 300 }, [box(280)], {
        min: 0,
        max: Number.POSITIVE_INFINITY,
      }),
    ).toBe(36);
    // 初めから無ければ、送れなくてもよい
    expect(shiftAway({ x: 50, y: 300 }, [box(100)], fixed)).toBe(0);
  });

  it("外した先に、ほかの確かめのボタンが来る時は、それも避ける", () => {
    // 近い方（-17）へ動かすと、上のボタンが押した所に来る
    expect(shiftAway({ x: 50, y: 285 }, [box(280), box(230)], anywhere)).toBe(
      51,
    );
  });
});
