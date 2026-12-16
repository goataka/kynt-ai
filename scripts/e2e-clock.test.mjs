import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// 画面の通しテストの時計は、e2e/helpers.ts の at で合わせる。page.clock を直に使うと、
// openWithTestData が時計を試しのデータの日付に戻してしまう（不具合の記録 D-004）
describe("画面の通しテストの時計", () => {
  it("helpers.ts の外で page.clock を直に使わない", () => {
    const dir = "e2e";
    const found = readdirSync(dir)
      .filter((name) => name.endsWith(".ts") && name !== "helpers.ts")
      .filter((name) =>
        /\.clock\./.test(readFileSync(join(dir, name), "utf8")),
      );
    expect(found).toEqual([]);
  });
});
