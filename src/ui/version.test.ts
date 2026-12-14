import { buildInfo, versionLabel } from "./version";

describe("versionLabel", () => {
  it("版、作った日、目印を1行にする", () => {
    expect(
      versionLabel({
        version: "0.1.0",
        builtAt: "2026-12-14",
        commit: "abc1234",
      }),
    ).toBe("版 0.1.0（2026-12-14 作成、abc1234）");
  });
});

describe("buildInfo", () => {
  it("package.json の版と、日本の日付が入る", () => {
    expect(buildInfo.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(buildInfo.builtAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(buildInfo.commit).not.toBe("");
  });
});
