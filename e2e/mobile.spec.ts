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

test(
  "AC-K44 スマートフォンで開いてすぐ、今の状態と時刻と、親指の届く大きな打刻のボタンが見え、表は1行ずつ読める",
  { tag: ["@UC-08", "@UC-11", "@P-04", "@P-05"] },
  async ({ page }) => {
    await at(page, "2026-12-18T08:55");
    await openWithTestData(page);
    await login(page, "E004");
    const viewport = page.viewportSize();
    if (viewport === null) throw new Error("画面の大きさが分かりません");

    // 打刻：動かさずに、状態と時刻と大きなボタンが1画面目に入る。押せないボタンは出ない
    await expect(page.getByText("勤務前", { exact: true })).toBeVisible();
    await expect(page.locator(".punch-clock time")).toHaveText("08:55");
    const clockIn = page.getByRole("button", { name: "出勤", exact: true });
    const box = await clockIn.boundingBox();
    expect(box).not.toBeNull();
    if (box === null) return;
    expect(box.height).toBeGreaterThanOrEqual(48);
    expect(box.width).toBeGreaterThanOrEqual(viewport.width * 0.8);
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
    await expect(page.getByRole("button", { name: "退勤" })).toHaveCount(0);

    await clockIn.click();
    await expect(page.getByText("勤務中（08:55から）")).toBeVisible();
    const clockOut = page.getByRole("button", { name: "退勤" });
    await expect(clockOut).toBeInViewport();
    // 同じ所が退勤に変わるため、押した直後は押せず、二度押しで退勤が残らない。少し待つと押せる
    await expect(clockOut).toBeDisabled();
    await expect(clockOut).toBeEnabled();
    await expectNoSideScroll(page);

    // 勤務表：日付の欄が1字ずつ縦に折れず、1行で読める。タブは上に留まる
    await openTab(page, "勤務表");
    const firstDate = page
      .getByRole("table", { name: /勤務表/ })
      .getByRole("cell", { name: "2026-12-01", exact: true });
    const cell = await firstDate.boundingBox();
    expect(cell).not.toBeNull();
    if (cell === null) return;
    expect(cell.height).toBeLessThan(48);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect(
      page.getByRole("navigation", { name: "画面の切り替え" }),
    ).toBeInViewport();
    await expectNoSideScroll(page);
  },
);

test(
  "AC-K46 勤務表を開くと、動かさずに今月の合計と日の行が見え、確定のボタンは表の後ろにある",
  { tag: ["@UC-10", "@UC-11", "@P-04", "@P-05"] },
  async ({ page }) => {
    await at(page, "2026-12-18T08:55");
    await openWithTestData(page);
    await login(page, "E004");
    const viewport = page.viewportSize();
    if (viewport === null) throw new Error("画面の大きさが分かりません");

    await openTab(page, "勤務表");
    await page.evaluate(() => window.scrollTo(0, 0));
    // 今月の合計（実労働、法定外、出勤日数、締め）が1画面目に入る
    await expect(page.locator(".summary-tiles")).toBeInViewport({ ratio: 1 });
    // スマートフォンの幅では1行、PC の幅では5行が、1画面目に入る（使いやすさの目標 T-3）
    const rows = viewport.width <= 600 ? 1 : 5;
    await expect(
      page
        .getByRole("table", { name: /勤務表/ })
        .locator("tbody tr")
        .nth(rows - 1),
    ).toBeInViewport({ ratio: 1 });
    // 確定のボタンは、表と合計の後ろにある
    const table = await page
      .getByRole("table", { name: /勤務表/ })
      .boundingBox();
    const confirm = await page
      .getByRole("button", { name: "この月の勤務表を確定する" })
      .boundingBox();
    expect(table).not.toBeNull();
    expect(confirm).not.toBeNull();
    if (table === null || confirm === null) return;
    expect(confirm.y).toBeGreaterThan(table.y + table.height);
  },
);
