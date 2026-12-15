import { expect, test, type Page } from "@playwright/test";
import { login, openWithTestData } from "./helpers";

// 確認用の版（/preview/）は、PR の確かめで手元に作った版（pnpm build:preview で dist/preview に作る）で確かめる。NF-13
// 公開の後は、e2e.yml の preview のジョブが、開けることと版が合うことを、公開版の確かめとは別に見る
test.skip(
  process.env.E2E_BASE_URL !== undefined,
  "公開中の画面では、確認用の場所は別のジョブで確かめる",
);

const previewPrefix = "kynt-ai-preview:";

/** 確認用の版のもの以外の保存。公開版の利用者のデータと、同じサイトのほかのページのもの */
function outsidePreview(page: Page, area: "localStorage" | "sessionStorage") {
  return page.evaluate(
    ({ area, previewPrefix }) => {
      const storage = window[area];
      return Object.fromEntries(
        Object.keys(storage)
          .filter((key) => !key.startsWith(previewPrefix))
          .map((key) => [key, storage.getItem(key)]),
      );
    },
    { area, previewPrefix },
  );
}

function previewBanner(page: Page) {
  return page.getByRole("note", { name: "確認用の版", exact: true });
}

test("AC-K30 AC-K37 NF-13 確認用の版は、帯を出し、公開版のデータを読まず、書かず、消さない。公開版の足元にだけ確認用へのリンクがある", async ({
  context,
}) => {
  // 公開版で試しのデータを読み込み、ログインしておく
  const release = await context.newPage();
  await openWithTestData(release);
  await login(release, "E001");
  const releaseData = await outsidePreview(release, "localStorage");
  expect(Object.keys(releaseData).length).toBeGreaterThan(0);

  // 同じブラウザで確認用の版を開く。公開版のデータは見えず、「はじめに」から始まる
  const preview = await context.newPage();
  await preview.goto("./preview/app/");
  await expect(previewBanner(preview)).toContainText("確認用の版です。");
  await expect(previewBanner(preview)).toContainText(
    "仕事のデータは入れず、プライベートウィンドウで開いてください",
  );
  await expect(previewBanner(preview)).toContainText(/版 [0-9a-z手元]+/);
  await expect(
    preview.getByRole("heading", { name: "はじめに" }),
  ).toBeVisible();

  // 確認用の版で試しのデータを読み込み、ログインする。保存は確認用の接頭辞のキーにだけ入る
  await preview.getByRole("button", { name: "試しのデータを読み込む" }).click();
  await expect(preview.getByRole("heading", { name: "はじめに" })).toBeHidden();
  await login(preview, "E004");
  const previewKeys = await preview.evaluate(() => Object.keys(localStorage));
  expect(previewKeys.some((key) => key.startsWith(previewPrefix))).toBe(true);
  expect(await outsidePreview(preview, "sessionStorage")).toEqual({});

  // 公開版のデータは変わらず、公開版の画面もそのまま使える
  expect(await outsidePreview(release, "localStorage")).toEqual(releaseData);
  await release.reload();
  await expect(
    release.getByRole("button", { name: "ログアウト" }),
  ).toBeVisible();
  await expect(previewBanner(release)).toHaveCount(0);

  // 確認用の紹介ページにも帯が出て、確認用へのリンクは隠れる（AC-K37）。
  // 公開版の紹介ページには帯が無く、確認用へのリンクは足元の1つだけ
  await preview.goto("./preview/");
  await expect(previewBanner(preview)).toBeVisible();
  await expect(
    preview.getByRole("link", { name: "開発版（確認用）を開く" }),
  ).toBeHidden();
  await release.goto("./");
  await expect(previewBanner(release)).toHaveCount(0);
  await expect(release.locator('a[href*="preview"]')).toHaveCount(1);
  await expect(
    release
      .getByRole("contentinfo")
      .getByRole("link", { name: "開発版（確認用）を開く" }),
  ).toBeVisible();
});
