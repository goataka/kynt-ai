import { expect, test, type Page } from "@playwright/test";
import { login, openTab, openWithTestData } from "./helpers";
import { pressRepeatedly, sizes, wide } from "./press-repeatedly";

/*
 * 守る条件（不具合 D-113、AC-K59）
 * 1. データを消す、試しのデータに置き換えるボタンを、同じ所で何度続けて押しても、確かめの欄が開くだけで、データは変わらない
 * 2. 画面の幅と高さ（送れない時も）、押す所、押す間によらない
 * 3. キーボードの Enter を続けて押しても、変わらない
 */

const openers = ["データを消して自社で始める", "試しのデータで置き換える"];
const screens = [...sizes, [390, 844], [1280, 4000]] as const;

/** 保存した中身の全部。最後に使った時刻のような、押すたびに変わるものは除く */
const statesOf = (page: Page) =>
  page.evaluate(() =>
    Object.fromEntries(
      Object.keys(localStorage)
        .filter((key) => /(employees|auditLogs|requests|settings)$/.test(key))
        .map((key) => [key, localStorage.getItem(key)!]),
    ),
  );

async function open(page: Page) {
  await openTab(page, "データ管理");
  await expect(page.getByRole("button", { name: openers[0]! })).toBeVisible();
}

test.describe("データを消す、置き換えるボタンを、同じ所で続けて押す", () => {
  test.describe.configure({ timeout: wide ? 900_000 : 90_000 });
  for (const name of openers) {
    test(
      `AC-K59 続けて押しても、データは変わらない：${name}`,
      { tag: ["@UC-15"] },
      async ({ page }) => {
        await openWithTestData(page);
        await login(page, "E001");
        expect(Object.keys(await statesOf(page)).length).toBeGreaterThan(2);
        await pressRepeatedly(
          page,
          statesOf,
          () => open(page),
          async () => ({
            button: page.getByRole("button", { name }),
            changed: [],
          }),
          screens,
        );
      },
    );

    test(
      `AC-K59 Enter を続けて押しても、データは変わらない。確かめの欄に位置が移る：${name}`,
      { tag: ["@UC-15"] },
      async ({ page }) => {
        await openWithTestData(page);
        await login(page, "E001");
        await open(page);
        const before = await statesOf(page);
        await page.getByRole("button", { name }).press("Enter");
        const confirm = page.getByRole("alert").filter({ hasText: "よろしい" });
        await expect(confirm).toBeFocused();
        for (let count = 0; count < 5; count += 1)
          await page.keyboard.press("Enter");
        expect(await statesOf(page)).toEqual(before);
        // Tab の次は、進めるボタン
        await page.keyboard.press("Tab");
        await expect(confirm.getByRole("button").first()).toBeFocused();
      },
    );
  }
});
