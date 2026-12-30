import { expect, test } from "@playwright/test";
import { at, login, openTab, openWithTestData, switchUser } from "./helpers";

/**
 * 画面の自動確認が無かったユースケース（docs/requirements/use-cases.md）を、利用者の流れのとおりに通す
 */

test(
  "AC-B05 シフト 店長が月と人を選び、日ごとの勤務パターンを保存できる",
  { tag: ["@UC-12", "@P-03", "@P-05"] },
  async ({ page }) => {
    await at(page, "2026-12-01T09:00");
    await openWithTestData(page);
    await login(page, "E008");
    await openTab(page, "シフト");
    await page.getByLabel("月", { exact: true }).fill("2026-12");
    await expect(page.getByLabel("対象の人")).toHaveValue("E009");
    await page.getByLabel("2026-12-03の勤務パターン").selectOption("P2");
    await page.getByRole("button", { name: "シフトを保存する" }).click();
    await expect(
      page.getByText(/2026-12のシフトを保存しました（1日を変えました）。/),
    ).toBeVisible();
  },
);

test(
  "AC-B44 人事がパソコンでシフトを開くと、全員の1か月が、横に動かさずに見える",
  { tag: ["@UC-12", "@P-02"] },
  async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await at(page, "2026-12-15T09:00");
    await openWithTestData(page);
    await login(page, "E002");
    await openTab(page, "シフト");
    const table = page.getByRole("table", { name: "2026-12の全員の表" });
    await expect(table.getByRole("columnheader")).toHaveCount(32);
    const frame = page.locator(".table-scroll", { has: table });
    expect(
      await frame.evaluate((e) => e.scrollWidth - e.clientWidth),
    ).toBeLessThanOrEqual(1);
    await table
      .getByRole("button", { name: "小林 亮のシフトを割り当てる" })
      .click();
    await expect(page.getByLabel("対象の人")).toHaveValue("E009");
    await expect(page.getByLabel("対象の人")).toBeInViewport();
  },
);

test(
  "AC-I01 AC-I02 監査 ログインした人で監査ログを探し、CSVで書き出せる",
  { tag: ["@UC-14", "@P-07"] },
  async ({ page }) => {
    await at(page, "2026-12-15T09:00");
    await openWithTestData(page);
    // 試しのデータには12月の打刻が入っているので、監査ログはログインで残す
    await login(page, "E004");
    await switchUser(page, "E010");
    await openTab(page, "監査ログ");
    await page.getByLabel("開始日").fill("2026-12-15");
    await page.getByLabel("終了日").fill("2026-12-15");
    await page.getByLabel("操作した人").selectOption("E004");
    const results = page.getByRole("table", { name: "監査ログの検索の結果" });
    await expect(
      results.getByRole("row").filter({ hasText: "ログイン" }).first(),
    ).toBeVisible();

    const downloading = page.waitForEvent("download");
    await page.getByRole("button", { name: "監査ログをCSVで書き出す" }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toBe(
      "kynt-ai-audit-2026-12-15-2026-12-15.csv",
    );
    const path = await download.path();
    const { readFile } = await import("node:fs/promises");
    const csv = await readFile(path, "utf8");
    expect(csv).toContain("E004");
    expect(csv).toContain("ログイン");
  },
);
