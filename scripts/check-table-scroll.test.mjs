import { describe, expect, it } from "vitest";
import { rawFramesOf } from "./check-table-scroll.mjs";

describe("表の枠の確かめ", () => {
  it("div で直に作った枠を見つける", () => {
    expect(
      rawFramesOf('<p>説明</p>\n      <div className="table-scroll">'),
    ).toEqual([{ line: 2, text: '<div className="table-scroll">' }]);
  });

  it("部品で作った枠は見つけない", () => {
    expect(rawFramesOf('<TableScroll label="表">')).toEqual([]);
  });
});
