import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * 初めての人が最初に開く3ページ（ログインの前の画面、紹介ページ、リリース情報）と、使い方のページの使いやすさの自動の確認
 * WCAG 2.2 の A と AA に当たる項目（押す所の大きさを含む。QA-08）を axe で確かめる。コントラストは明るい配色と暗い配色の両方で見る
 * 利用者：キーボードや読み上げで使う人、弱視の人を含む、初めて kynt-ai を知った人
 */
const pages = [
  { name: "ログインの前の画面", path: "./app/" },
  { name: "紹介ページ", path: "./" },
  { name: "リリース情報", path: "./about/releases/" },
  { name: "機能一覧", path: "./about/features/" },
  { name: "使い方（機能リファレンス）", path: "./manual/feature-reference/" },
] as const;

async function violations(page: Page) {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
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
      test(`${target.name}に、WCAG 2.2 AA の自動で見つかる問題が無い`, async ({
        page,
      }) => {
        await page.goto(target.path);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        expect(await violations(page)).toEqual([]);
      });
    }
  });
}

test.describe("画面を拡大した時の幅（WCAG 1.4.10、QA-08）", () => {
  // 1280ピクセルの画面を400%に拡大した時と同じ、320ピクセルの幅で見る
  test.use({ viewport: { width: 320, height: 640 } });

  for (const target of pages) {
    test(`${target.name}は、320ピクセルの幅で横にはみ出さない`, async ({
      page,
    }) => {
      await page.goto(target.path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow).toBeLessThanOrEqual(1);
    });
  }
});

test.describe("キーボードだけで使う", () => {
  test("紹介ページは、最初のタブで「本文へ移る」が見え、押すと本文へ移る", async ({
    page,
  }) => {
    await page.goto("./");
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "本文へ移る" });
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/#main$/);
  });

  test("リリース情報は、タブで「アプリで試す」まで進み、Enter でアプリへ移れる", async ({
    page,
  }) => {
    await page.goto("./about/releases/");
    const link = page
      .locator('[data-feature="打刻"]')
      .getByRole("link", { name: /アプリで試す/ });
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

  test("AC-K39 AC-K47 ログインの前の画面は、タブで試しのデータの読み込みを通ってログインの欄まで進める", async ({
    page,
  }) => {
    await page.goto("./app/");
    const focusedName = () =>
      page.evaluate(() => {
        const el = document.activeElement;
        return el?.getAttribute("aria-label") ?? el?.textContent?.trim() ?? "";
      });
    // 紹介のリンクより前に、試しのデータの読み込みに着く。従業員がまだいない間はログインの欄は無い
    const order: string[] = [];
    for (let i = 0; i < 16; i += 1) {
      await page.keyboard.press("Tab");
      order.push(await focusedName());
      if (order.at(-1) === "試しのデータを読み込む") break;
    }
    expect(order).toContain("試しのデータを読み込む");
    expect(order).not.toContain("kynt-ai のくわしい紹介");
    await expect(page.getByRole("textbox", { name: "従業員番号" })).toHaveCount(
      0,
    );

    // 読み込むと、役割を選ぶボタンへ移り、そのままタブでログインの欄に着く
    await page.keyboard.press("Enter");
    const login = page.getByRole("textbox", { name: "従業員番号" });
    for (let i = 0; i < 40; i += 1) {
      if (await login.evaluate((el) => el === document.activeElement)) break;
      await page.keyboard.press("Tab");
    }
    await expect(login).toBeFocused();
  });
});
