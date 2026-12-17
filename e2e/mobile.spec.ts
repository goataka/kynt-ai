import { expect, test, type Page } from "@playwright/test";
import {
  at,
  login,
  logScreenshot,
  openTab,
  openWithTestData,
  switchUser,
} from "./helpers";

/** ページ全体が横に広がらず、横に動かさずに使える */
async function expectNoSideScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
}

test(
  "AC-K06 AC-K25 スマートフォンの幅で、打刻、勤務表、申請、承認が使える",
  { tag: ["@UC-08", "@UC-11", "@P-04", "@P-05"] },
  async ({ page }) => {
    await openWithTestData(page);
    await login(page, "E010");
    await expectNoSideScroll(page);

    await page.getByRole("button", { name: "出勤" }).click();
    await expect(
      page.getByRole("list", { name: "今日の打刻" }).getByText(/出勤/),
    ).toBeVisible();

    await openTab(page, "勤務表");
    await expect(page.getByRole("heading", { name: "勤務表" })).toBeVisible();
    await expectNoSideScroll(page);

    await openTab(page, "申請");
    await page.getByLabel("理由", { exact: true }).fill("月末の締め");
    await page.getByRole("button", { name: "申請する" }).click();
    await expectNoSideScroll(page);

    await switchUser(page, "E001");
    await openTab(page, "承認（1件）");
    await page.getByRole("button", { name: "承認する" }).click();
    await page.getByRole("button", { name: "承認を確定する" }).click();
    await expect(page.getByText("承認待ちの申請はありません。")).toBeVisible();
    await expectNoSideScroll(page);
  },
);

test("紹介ページは、スマートフォンの幅で横に動かさずに読める", async ({
  page,
}) => {
  await page.goto("./");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expectNoSideScroll(page);
});

test("リリース情報とログインの前の画面は、スマートフォンの幅で横に動かさずに読める", async ({
  page,
}) => {
  await page.goto("./about/releases/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expectNoSideScroll(page);
  await page.goto("./app/");
  await expect(page.getByRole("heading", { name: "ログイン" })).toBeVisible();
  await expectNoSideScroll(page);
});

test("紹介ページに載せる、スマートフォンでの打刻の画像を撮る", async ({
  page,
}) => {
  // 試しのデータ（架空の会社と人）で撮る。手順は e2e/about-screenshots.spec.ts
  await at(page, "2026-12-18T08:55");
  await openWithTestData(page);
  await login(page, "E004");
  await expect(
    page.getByRole("heading", { name: "打刻", exact: true }),
  ).toBeVisible();
  await page.screenshot({ path: "test-results/about-images/punch-phone.png" });
  // 紹介ページの画像の大きさ（540×1099）は Pixel 7 の幅と高さで決めてあるため、iPhone の回はログに出さない
  if (test.info().project.name === "スマートフォン") {
    await logScreenshot(page, "about-punch-phone", "png");
  }
});
