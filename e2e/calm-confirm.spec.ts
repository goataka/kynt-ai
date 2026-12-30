import { expect, test, type Locator } from "@playwright/test";
import { at, login, openTab, openWithTestData } from "./helpers";

/**
 * 確かめの枠が赤いのは、先に見る知らせがある時だけ。AC-G29
 * 利用者：本人、上長。直す所が無いのに、誤りが出たと思って手を止めないようにする
 */
const frame = (proceed: Locator) =>
  proceed.locator("xpath=ancestor::div[2]").evaluate((element) => {
    const { backgroundColor, borderLeftWidth } = getComputedStyle(element);
    return { backgroundColor, borderLeftWidth };
  });
const calm = { backgroundColor: "rgba(0, 0, 0, 0)", borderLeftWidth: "0px" };

test.describe("知らせの無い確かめを、誤りと同じ赤い枠にしない", () => {
  for (const width of [390, 1280])
    test(
      `AC-G29 幅${width}pxで、本人の確定は赤くなく、知らせのある時は赤い`,
      { tag: ["@UC-06", "@P-06", "@P-03"] },
      async ({ page }) => {
        await page.setViewportSize({ width, height: 800 });
        await at(page, "2026-12-18T10:00");
        await openWithTestData(page);
        await login(page, "E006");
        await openTab(page, "勤務表");
        const month = page.getByLabel("月", { exact: true });
        const open = page.getByRole("button", {
          name: "この月の勤務表を確定する",
        });

        await test.step("期間の途中の12月は、赤い枠で知らせる", async () => {
          await month.fill("2026-12");
          await open.click();
          const proceed = page.getByRole("button", {
            name: "このまま確定する",
          });
          await expect(proceed).toBeInViewport();
          const { backgroundColor, borderLeftWidth } = await frame(proceed);
          expect(backgroundColor).not.toBe(calm.backgroundColor);
          expect(borderLeftWidth).toBe("4px");
          await page.getByRole("button", { name: "やめる" }).click();
        });

        await test.step("要確認の日の無い11月は、赤い枠にしない", async () => {
          await month.fill("2026-11");
          await open.click();
          const proceed = page.getByRole("button", {
            name: "確定する",
            exact: true,
          });
          await expect(proceed).toBeInViewport();
          await expect(proceed).toBeFocused();
          expect(await frame(proceed)).toEqual(calm);
          await proceed.click();
          await expect(page.getByText("締めの状態：本人が確定")).toBeVisible();
        });
      },
    );

  test(
    "AC-G29 月の確定の差し戻しは、赤い枠にせず、伝えることの欄はボタンの上に広く出る",
    { tag: ["@UC-06", "@P-03"] },
    async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 800 });
      await at(page, "2026-12-18T10:00");
      await openWithTestData(page);
      await login(page, "E003");
      await openTab(page, "承認");
      await page.getByRole("button", { name: "月の確定を差し戻す" }).click();
      const proceed = page.getByRole("button", { name: "差し戻しを確定する" });
      await expect(proceed).toBeInViewport();
      expect(await frame(proceed)).toEqual(calm);
      const field = (await page
        .getByLabel("本人に伝えること（任意）")
        .boundingBox())!;
      const button = (await proceed.boundingBox())!;
      expect(field.width).toBeGreaterThan(240);
      expect(field.y + field.height).toBeLessThan(button.y);
    },
  );
});
