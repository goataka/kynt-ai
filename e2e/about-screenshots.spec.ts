import { expect, test, type Page } from "@playwright/test";
import {
  login,
  openTab,
  openWithTestData,
  printForExtraction,
} from "./helpers";

/**
 * 紹介ページに載せる画面の画像を、試しのデータ（架空の会社と人）で撮る
 * 画像は test-results/about-images/ に出る。CI の e2e-report から取り出し、
 * 縮めてから public/about/images/ に置く。手順は docs/development.md
 * 時計を2026年12月18日に合わせ、毎回同じ画面になるようにする
 */
const outputDirectory = "test-results/about-images";

async function prepare(page: Page, id: string) {
  await page.clock.setFixedTime(new Date("2026-12-18T18:30:00+09:00"));
  await openWithTestData(page);
  await login(page, id);
}

async function shoot(page: Page, name: string) {
  // タブの並びを上の端にして、タブと開いた画面が入るようにする
  await page.evaluate(() => {
    const nav = document.querySelector("nav");
    const top = nav ? nav.getBoundingClientRect().top + window.scrollY : 0;
    window.scrollTo(0, Math.max(0, top - 16));
  });
  const image = await page.screenshot({
    path: `${outputDirectory}/${name}.png`,
  });
  printForExtraction(name, image);
}

test.describe("紹介ページの画面の画像", () => {
  test.use({ viewport: { width: 880, height: 820 } });

  test("従業員の勤務表", async ({ page }) => {
    await prepare(page, "E004");
    await openTab(page, "勤務表");
    await page.getByLabel("月", { exact: true }).fill("2026-12");
    await expect(page.getByRole("heading", { name: "勤務表" })).toBeVisible();
    await shoot(page, "timesheet");
  });

  test("上長の承認", async ({ page }) => {
    await prepare(page, "E003");
    await openTab(page, /^承認/);
    await expect(page.getByRole("heading", { name: "承認" })).toBeVisible();
    await shoot(page, "approval");
  });

  test("人事の36協定の状況", async ({ page }) => {
    await prepare(page, "E002");
    await openTab(page, "36協定");
    await expect(
      page.getByRole("heading", { name: "36協定の状況" }),
    ).toBeVisible();
    await shoot(page, "overtime");
  });

  test("人事の締めと出力", async ({ page }) => {
    await prepare(page, "E002");
    await openTab(page, "締めと出力");
    await expect(
      page.getByRole("heading", { name: "月の締めと給与向けの出力" }),
    ).toBeVisible();
    await shoot(page, "closing");
  });
});
