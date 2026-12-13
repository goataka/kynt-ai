import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * 初めての人が最初に開く3ページ（ログインの前の画面、紹介ページ、リリース情報）の使いやすさの自動の確認
 * WCAG 2.1 の A と AA に当たる項目を axe で確かめる。コントラストは明るい配色と暗い配色の両方で見る
 * 利用者：キーボードや読み上げで使う人、弱視の人を含む、初めて kynt-ai を知った人
 */
const pages = [
  { name: "ログインの前の画面", path: "./" },
  { name: "紹介ページ", path: "./about/" },
  { name: "リリース情報", path: "./about/releases/" },
] as const;

async function violations(page: Page) {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  return result.violations.map((violation) => ({
    id: violation.id,
    help: violation.help,
    targets: violation.nodes.map((node) => node.target.join(" ")),
  }));
}

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`使いやすさ（${colorScheme === "light" ? "明るい" : "暗い"}配色）`, () => {
    test.use({ colorScheme });

    for (const target of pages) {
      test(`${target.name}に、WCAG 2.1 AA の自動で見つかる問題が無い`, async ({
        page,
      }) => {
        await page.goto(target.path);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        expect(await violations(page)).toEqual([]);
      });
    }
  });
}

test.describe("キーボードだけで使う", () => {
  test("紹介ページは、最初のタブで「本文へ移る」が見え、押すと本文へ移る", async ({
    page,
  }) => {
    await page.goto("./about/");
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "本文へ移る" });
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/#main$/);
  });

  test("リリース情報は、タブで「実証版で試す」まで進み、Enter で実証版へ移れる", async ({
    page,
  }) => {
    await page.goto("./about/releases/");
    const link = page
      .locator('[data-feature="打刻"]')
      .getByRole("link", { name: /実証版で試す/ });
    for (let i = 0; i < 60; i += 1) {
      await page.keyboard.press("Tab");
      if (await link.evaluate((el) => el === document.activeElement)) break;
    }
    await expect(link).toBeFocused();
    await expect(link).toBeInViewport();
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("heading", { level: 1, name: "kynt-ai 勤怠管理" }),
    ).toBeVisible();
  });

  test("ログインの前の画面は、タブで入口のリンクを通ってログインの欄まで進める", async ({
    page,
  }) => {
    await page.goto("./");
    const order: string[] = [];
    for (let i = 0; i < 12; i += 1) {
      await page.keyboard.press("Tab");
      order.push(
        await page.evaluate(() => {
          const el = document.activeElement;
          return (
            el?.getAttribute("aria-label") ?? el?.textContent?.trim() ?? ""
          );
        }),
      );
      if (
        await page
          .getByRole("textbox", { name: "従業員番号" })
          .evaluate((el) => el === document.activeElement)
      ) {
        break;
      }
    }
    expect(order[0]).toBe("kynt-ai の紹介と試し方");
    expect(order[1]).toBe("できるようになったこと（リリース情報）");
    await expect(
      page.getByRole("textbox", { name: "従業員番号" }),
    ).toBeFocused();
  });
});
