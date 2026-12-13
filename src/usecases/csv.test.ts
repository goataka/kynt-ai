import { parseCsv, toCsv } from "./csv";

describe("toCsv の数式の注入を防ぐ", () => {
  it("数式として読まれる文字で始まる文字の値は、先頭にアポストロフィを付ける", () => {
    const csv = toCsv([["=1+1", "+cmd", "@SUM(A1)", "-x", "＝1", "\tA"]]);
    expect(csv).toBe(`﻿'=1+1,'+cmd,'@SUM(A1),'-x,'＝1,'\tA\r\n`);
  });

  it("数と負の時間はそのまま出す", () => {
    expect(toCsv([[-3, "-1:30", "-0.5", "8:00", "E001"]])).toBe(
      "﻿-3,-1:30,-0.5,8:00,E001\r\n",
    );
  });

  it("引用符で囲む値にも付ける", () => {
    expect(toCsv([['=HYPERLINK("x","y")']])).toBe(
      `﻿"'=HYPERLINK(""x"",""y"")"\r\n`,
    );
  });

  it("書き出した値を読み込むと元に戻る", () => {
    const rows = [["=1+1", "@a", "名前", "-1:30", "'普通の引用"]];
    expect(parseCsv(toCsv(rows))).toEqual(rows);
  });
});
