import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { at, login, openTab, openWithTestData } from "./helpers";

test(
  "AC-K107 お知らせの欄は、キーボードで開いて読み、Esc で閉じると押した所へ戻り、直しに行く画面へ進める",
  { tag: ["@UC-07", "@P-02"] },
  async ({ page }) => {
    await at(page, "2026-12-28T10:00");
    await openWithTestData(page);
    await login(page, "E002");
    await openTab(page, "締めと出力");
    await expect(page.getByRole("region", { name: "お知らせ" })).toHaveCount(0);

    const button = page.getByRole("button", { name: /^お知らせ \d+件$/ });
    await button.focus();
    await page.keyboard.press("Enter");
    const panel = page.getByRole("dialog", { name: "お知らせ" });
    await expect(panel).toBeVisible();
    // 開いている間は、後ろの画面へ移らない
    for (let i = 0; i < 30; i += 1) {
      await page.keyboard.press("Tab");
      expect(
        await page.evaluate(
          () =>
            document.activeElement === document.body ||
            document.activeElement?.closest("dialog") !== null,
        ),
      ).toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await expect(button).toBeFocused();

    // 欄の外を押しても閉じる。同じ所を続けて押しても、ほかの操作は起きない
    await button.dblclick();
    await expect(panel).toHaveCount(0);
    await expect(
      page.getByRole("heading", { level: 2, name: /月の締め/ }),
    ).toBeVisible();

    // 名前のある知らせから、その人の勤務表を開き、元の画面へ戻れる
    await button.click();
    await panel
      .getByRole("listitem")
      .filter({ hasText: "小林 亮" })
      .getByRole("button", { name: "勤務表を開く" })
      .click();
    await expect(panel).toHaveCount(0);
    await expect(
      page.getByRole("table", { name: /小林 亮.*勤務表|勤務表/ }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /締めと出力.*戻る/ }),
    ).toBeVisible();
  },
);

for (const colorScheme of ["light", "dark"] as const)
  test(`AC-K107 QA-08 お知らせの欄に、使いやすさの自動の確認（WCAG 2.2 の A と AA）で違反が無い：${colorScheme}`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme });
    // 年5日を取れていない知らせ（上限超過と同じ扱い）と、ほかの知らせの両方が出る日
    await at(page, "2027-01-20T10:00");
    await openWithTestData(page);
    await login(page, "E002");
    await page.getByRole("button", { name: /^お知らせ \d+件$/ }).click();
    await expect(page.locator(".notice-panel li.violation")).not.toHaveCount(0);
    await expect(
      page.locator(".notice-panel li:not(.violation)"),
    ).not.toHaveCount(0);
    const { violations } = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(violations.map(({ id, nodes }) => [id, nodes.length])).toEqual([]);
  });
