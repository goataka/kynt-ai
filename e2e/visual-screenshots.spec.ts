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
