import { expect, test, type Page } from "@playwright/test";
import { at, login, logScreenshot, openTab, openWithTestData } from "./helpers";

/**
 * 見た目の質の点検に使う画面の画像を、試しのデータ（架空の会社と人）で撮る
 * 画像は test-results/visual/ に出て、CI の e2e-report に入る。
 * 見た目を変えるPRで、変える前と後の画像を比べるのに使う。手順は docs/design/visual-guidelines.md
 * 時計を2026年12月18日に合わせ、毎回同じ画面になるようにする
 */
const outputDirectory = "test-results/visual";

async function prepare(page: Page, id: string) {
  await at(page, "2026-12-18T18:30");
  await openWithTestData(page);
  await login(page, id);
}

async function shoot(page: Page, name: string) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: `${outputDirectory}/${name}.png` });
  await logScreenshot(page, name, "jpeg");
}

test.describe("見た目の点検の画像（パソコン）", () => {
  test.use({ viewport: { width: 1100, height: 900 } });

  test("ログインの前の入口", async ({ page }) => {
    await at(page, "2026-12-18T18:30");
    await page.goto("./app/");
    await expect(page.getByRole("heading", { name: "はじめに" })).toBeVisible();
    await shoot(page, "desktop-start");
  });

  test("従業員の打刻", async ({ page }) => {
    await prepare(page, "E004");
    await expect(
      page.getByRole("heading", { name: "打刻", exact: true }),
    ).toBeVisible();
    await shoot(page, "desktop-punch");
  });

  test("従業員の勤務表", async ({ page }) => {
    await prepare(page, "E004");
    await openTab(page, "勤務表");
    await page.getByLabel("月", { exact: true }).fill("2026-12");
    await expect(page.getByRole("heading", { name: "勤務表" })).toBeVisible();
    await shoot(page, "desktop-timesheet");
  });

  test("上長の承認", async ({ page }) => {
    await prepare(page, "E003");
    await openTab(page, /^承認/);
    await expect(page.getByRole("heading", { name: "承認" })).toBeVisible();
    await shoot(page, "desktop-approval");
  });

  test("管理者の従業員", async ({ page }) => {
    await prepare(page, "E001");
    await openTab(page, "従業員");
    await expect(
      page.getByRole("heading", { name: "従業員の管理" }),
    ).toBeVisible();
    await shoot(page, "desktop-employees");
  });

  test("紹介ページ", async ({ page }) => {
    await page.goto("./");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await shoot(page, "desktop-about");
  });
});

test.describe("見た目の点検の画像（暗い配色）", () => {
  test.use({ viewport: { width: 1100, height: 900 }, colorScheme: "dark" });

  test("従業員の打刻", async ({ page }) => {
    await prepare(page, "E004");
    await expect(
      page.getByRole("heading", { name: "打刻", exact: true }),
    ).toBeVisible();
    await shoot(page, "dark-punch");
  });
});

test.describe("見た目の点検の画像（スマートフォンの幅）", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("従業員の打刻", async ({ page }) => {
    await prepare(page, "E004");
    await expect(
      page.getByRole("heading", { name: "打刻", exact: true }),
    ).toBeVisible();
    await shoot(page, "phone-punch");
  });

  test("人事の「その他」を開いた一覧", async ({ page }) => {
    await prepare(page, "E002");
    await page
      .getByRole("navigation", { name: "画面の切り替え" })
      .getByRole("button", { name: "その他" })
      .click();
    await shoot(page, "phone-more");
  });

  test("従業員の勤務表", async ({ page }) => {
    await prepare(page, "E004");
    await openTab(page, "勤務表");
    await page.getByLabel("月", { exact: true }).fill("2026-12");
    await expect(page.getByRole("heading", { name: "勤務表" })).toBeVisible();
    await shoot(page, "phone-timesheet");
  });

  test("上長の承認", async ({ page }) => {
    await prepare(page, "E003");
    await openTab(page, /^承認/);
    await expect(page.getByRole("heading", { name: "承認" })).toBeVisible();
    await shoot(page, "phone-approval");
  });

  test("紹介ページ", async ({ page }) => {
    await page.goto("./");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await shoot(page, "phone-about");
  });
});

/**
 * 採点表の2回目で、まだ採点していない画面を撮る（docs/references/ux-scorecard.md）
 * 人とタブの組を、PC とスマートフォンの幅で撮る
 */
const otherScreens = [
  { id: "E004", tab: "申請", name: "request" },
  { id: "E004", tab: "休暇", name: "leave" },
  { id: "E004", tab: "パスワード", name: "password" },
  { id: "E008", tab: "状況", name: "status" },
  { id: "E008", tab: "シフト", name: "shifts" },
  { id: "E002", tab: "36協定", name: "overtime" },
  { id: "E001", tab: "締めと出力", name: "closing" },
  { id: "E001", tab: "監査ログ", name: "audit" },
  { id: "E001", tab: "会社のルール", name: "company" },
  { id: "E001", tab: "勤務形態", name: "work-styles" },
  { id: "E001", tab: "データ管理", name: "data" },
] as const;

for (const [width, height, prefix] of [
  [1100, 900, "desktop"],
  [390, 844, "phone"],
] as const) {
  test.describe(`見た目の点検の画像（ほかの画面、${prefix}）`, () => {
    test.use({ viewport: { width, height } });

    for (const screen of otherScreens) {
      test(`${screen.id} の${screen.tab}`, async ({ page }) => {
        await prepare(page, screen.id);
        await openTab(page, new RegExp(`^${screen.tab}`));
        await shoot(page, `${prefix}-${screen.name}`);
      });
    }
  });
}

test.describe("見た目の点検の画像（スマートフォンの幅、ほか）", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("管理者の従業員", async ({ page }) => {
    await prepare(page, "E001");
    await openTab(page, "従業員");
    await expect(
      page.getByRole("heading", { name: "従業員の管理" }),
    ).toBeVisible();
    await shoot(page, "phone-employees");
  });

  test("ログインの前の入口", async ({ page }) => {
    await at(page, "2026-12-18T18:30");
    await page.goto("./app/");
    await expect(page.getByRole("heading", { name: "はじめに" })).toBeVisible();
    await shoot(page, "phone-start");
  });
});
