import { expect, test } from "@playwright/test";
import { login, openTab, openWithTestData } from "./helpers";

/* 送るボタンを続けて押す確かめ（不具合 D-106、AC-D39） */
for (const [width, height] of [
  [320, 640],
  [390, 844],
  [1280, 800],
  [1440, 900],
] as const)
  test(
    `AC-D39 「申請する」を続けて押しても、Enter を続けて押しても、申請は1件だけできる：幅${width}`,
    { tag: ["@UC-09", "@P-04"] },
    async ({ page }) => {
      await page.setViewportSize({ width, height });
      await openWithTestData(page);
      await login(page, "E010");
      const count = () =>
        page.evaluate(() => {
          const key = Object.keys(localStorage).find((k) =>
            k.endsWith("requests"),
          )!;
          return (JSON.parse(localStorage.getItem(key)!) as unknown[]).length;
        });
      await openTab(page, "申請");
      const done = page.getByText("申請しました。", { exact: true });
      const button = page.getByRole("button", { name: "申請する" });
      for (const [hours, by] of [
        ["1", "mouse"],
        ["2", "Enter"],
      ] as const) {
        const before = await count();
        await page.getByLabel("時間", { exact: true }).fill(hours);
        await page.getByLabel("理由").fill("月末の締め");
        if (by === "mouse") {
          await button.click({ trial: true });
          const box = (await button.boundingBox())!;
          for (let times = 0; times < 4; times += 1) {
            await page.mouse.click(
              box.x + box.width / 2,
              box.y + box.height / 2,
            );
            await page.waitForTimeout(150);
          }
        } else {
          await button.focus();
          for (let times = 0; times < 4; times += 1) {
            await page.keyboard.press("Enter");
            await page.waitForTimeout(150);
          }
        }
        await expect(done).toBeVisible();
        await expect(page.getByRole("alert")).toHaveCount(0);
        expect(await count(), by).toBe(before + 1);
      }
      // 間を空けて、同じ中身のまま押すと、理由を出して断る
      const before = await count();
      await page.waitForTimeout(1200);
      await button.click();
      await expect(
        page.getByText("同じ中身の申請が、もう承認待ちにあります。"),
      ).toBeVisible();
      expect(await count()).toBe(before);
    },
  );
