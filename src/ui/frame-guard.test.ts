import { isFramed } from "./frame-guard";

describe("枠の中で開かれた時の守り D-046", () => {
  it("AC-K68 自分のタブで開いた時は、枠の中ではない", () => {
    const view = {};
    expect(isFramed({ self: view, top: view })).toBe(false);
  });

  it("AC-K68 ほかのページの枠の中で開いた時は、枠の中とする", () => {
    expect(isFramed({ self: {}, top: {} })).toBe(true);
  });

  it("AC-K68 外の窓が読めない時も、枠の中とする", () => {
    const view = {
      self: {},
      get top(): unknown {
        throw new Error("blocked");
      },
    };
    expect(isFramed(view)).toBe(true);
  });
});
