import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { at, login, openTab, openWithTestData, switchUser } from "./helpers";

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
      page.getByRole("heading", { level: 2, name: /月の締め|締めと出力/ }),
    ).toBeVisible();

    // 名前のある知らせから、その人の勤務表を開き、元の画面へ戻れる
    // 閉じた直後の同じ所は、続けて押した分として受けない。マウスを動かして戻すと押せる
    await page.mouse.move(0, 0);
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

for (const [width, height] of [
  [1920, 1080],
  [1440, 900],
  [1280, 640],
  [1152, 800],
  [1024, 768],
  [960, 700],
  [390, 844],
] as const)
  test(
    `AC-K107 お知らせの欄を、「閉じる」と欄の外で閉じて同じ所を続けて押しても、下のボタンは押されない：${width}×${height}`,
    { tag: ["@UC-07", "@P-02"] },
    async ({ page }) => {
      await page.setViewportSize({ width, height });
      await at(page, "2026-12-28T10:00");
      await openWithTestData(page);
      await login(page, "E002");
      const button = page.getByRole("button", { name: /^お知らせ \d+件$/ });
      const panel = page.getByRole("dialog", { name: "お知らせ" });
      const clockIn = page.getByRole("button", { name: "出勤", exact: true });
      await clockIn.scrollIntoViewIfNeeded();
      const below = await clockIn.boundingBox();
      await button.click();
      const close = panel.getByRole("button", { name: "閉じる" });
      const box = await close.boundingBox();
      const outside = await panel.boundingBox();
      if (!box || !outside || !below) throw new Error("欄が見えない");
      const points = [
        [box.x + box.width / 2, box.y + box.height / 2],
        // 欄の外の、下に「出勤」がある所。スマートフォンでは欄が画面いっぱいなので、外が無い
        ...(outside.x > below.x + 10 ? [[below.x + 5, below.y + 5]] : []),
      ] as const;
      for (const [x = 0, y = 0] of points) {
        if ((await panel.count()) === 0) await button.click();
        await expect(panel).toBeVisible();
        for (let count = 0; count < 4; count += 1) {
          await page.mouse.click(x, y);
          await page.waitForTimeout(count * 150);
        }
        await expect(panel).toHaveCount(0);
        // ログアウトも、出勤の打刻もしていない
        await expect(clockIn).toBeVisible();
      }
      // マウスを動かせば、同じ所も、ほかの所も、すぐに押せる
      await page.mouse.move(0, 0);
      await button.click();
      await close.click();
      await clockIn.click();
      await expect(page.getByText(/^勤務中/)).toBeVisible();
    },
  );

test(
  "AC-K107 パソコンの幅では、上の帯はどの幅でも1行に収まる",
  { tag: ["@UC-07", "@P-01", "@P-02"] },
  async ({ page }) => {
    await openWithTestData(page);
    for (const id of ["E001", "E002"]) {
      if (id === "E001") await login(page, id);
      else await switchUser(page, id);
      for (const width of [960, 980, 1024, 1152, 1280, 1440]) {
        await page.setViewportSize({ width, height: 800 });
        const bar = await page.locator(".app-bar").boundingBox();
        expect(bar?.height, `${id} 幅${width}`).toBeLessThanOrEqual(60);
        const over = await page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        );
        expect(over, `${id} 幅${width}`).toBeLessThanOrEqual(0);
      }
    }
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
