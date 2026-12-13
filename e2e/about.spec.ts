import { expect, test } from "@playwright/test";

/**
 * 紹介ページ（public/about/）の確認
 * 初めての人が、実証版であることと試し方を読み、実証版へ移れることを確かめる
 */
test.describe("紹介ページ", () => {
  test("実証版であること、試し方、よくある質問が出て、検索に載せない設定がある", async ({
    page,
  }) => {
    await page.goto("./about/");
    await expect(page).toHaveTitle(/kynt-ai（キンタイ）の紹介/);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("note", { name: "実証版です" })).toContainText(
      "サーバーには送られません",
    );
    await expect(page.getByRole("heading", { name: "試し方" })).toBeVisible();
    await expect(
      page.getByRole("table", { name: /役割ごとの試しのアカウント/ }),
    ).toContainText("E004");
    await expect(
      page.getByRole("heading", { name: "よくある質問" }),
    ).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      "content",
      /noindex/,
    );
  });

  test("よくある質問を開くと答えが読める", async ({ page }) => {
    await page.goto("./about/");
    const answer = page.getByText(/LocalStorage/);
    await expect(answer).toBeHidden();
    await page.getByText("入れたデータはどこに保存されますか").click();
    await expect(answer).toBeVisible();
  });

  test("画面の画像がすべて読み込める", async ({ page }) => {
    await page.goto("./about/");
    const images = page.locator("main img");
    const count = await images.count();
    for (let i = 0; i < count; i += 1) {
      const image = images.nth(i);
      await image.scrollIntoViewIfNeeded();
      await expect(image).toHaveAttribute("alt", /.+/);
      await expect
        .poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth))
        .toBeGreaterThan(0);
    }
  });

  test("外部のサイトから何も読み込まない", async ({ page, baseURL }) => {
    const origin = new URL(baseURL ?? "").origin;
    const requested: string[] = [];
    page.on("request", (request) => requested.push(request.url()));
    await page.goto("./about/");
    await page.mouse.wheel(0, 20_000);
    await page.waitForLoadState("networkidle");
    expect(requested.filter((url) => new URL(url).origin !== origin)).toEqual(
      [],
    );
  });

  test("「実証版を試す」から実証版の画面へ移れる", async ({ page }) => {
    await page.goto("./about/");
    await page
      .getByRole("main")
      .getByRole("link", { name: "実証版を試す" })
      .first()
      .click();
    await expect(
      page.getByRole("button", { name: "試しのデータを読み込む" }),
    ).toBeVisible();
  });
});
