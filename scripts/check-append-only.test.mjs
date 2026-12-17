import { firstMissingLine } from "./check-append-only.mjs";

const before = "# 作業記録\n\n- 08:00 一\n- 09:00 二\n";

describe("追記だけの記録の確かめ", () => {
  it("末尾に足しただけなら通る", () => {
    expect(firstMissingLine(before, `${before}- 10:00 三\n`)).toBeUndefined();
  });

  it("main を取り込んで、途中に新しい行が入っても通る", () => {
    const after = "# 作業記録\n\n- 08:00 一\n- 08:30 自分の行\n- 09:00 二\n";
    expect(firstMissingLine(before, after)).toBeUndefined();
  });

  it("前の行を書き換えると、その行を返す", () => {
    const after = "# 作業記録\n\n- 08:00 一（直した）\n- 09:00 二\n";
    expect(firstMissingLine(before, after)).toEqual({
      line: 3,
      text: "- 08:00 一",
    });
  });

  it("前の行を消すと、その行を返す", () => {
    const after = "# 作業記録\n\n- 09:00 二\n";
    expect(firstMissingLine(before, after)?.line).toBe(3);
  });

  it("前の行を入れ替えると、残っていない行を返す", () => {
    const after = "# 作業記録\n\n- 09:00 二\n- 08:00 一\n";
    expect(firstMissingLine(before, after)?.text).toBe("- 09:00 二");
  });
});
