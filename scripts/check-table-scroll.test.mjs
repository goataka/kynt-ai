import { describe, expect, it } from "vitest";
import { rawFramesOf, tablesOutsideFrame } from "./check-table-scroll.mjs";

describe("表の枠の確かめ", () => {
  it("div で直に作った枠を見つける", () => {
    expect(
      rawFramesOf('<p>説明</p>\n      <div className="table-scroll">'),
    ).toEqual([{ line: 2, text: '<div className="table-scroll">' }]);
  });

  it("部品で作った枠は見つけない", () => {
    expect(rawFramesOf('<TableScroll label="表">')).toEqual([]);
  });

  it("D-061 枠に入れていない表を見つける", () => {
    expect(tablesOutsideFrame("<>\n  <table>\n  </table>\n</>")).toEqual([
      { line: 2, text: "<table>" },
    ]);
  });

  it("枠の中の表と、わけを書いた枠の外の表は見つけない", () => {
    expect(
      tablesOutsideFrame(
        '<TableScroll label="表">\n  <table>\n  </table>\n</TableScroll>\n{/* TableScroll の外：印刷する表 */}\n<table>',
      ),
    ).toEqual([]);
  });
});
