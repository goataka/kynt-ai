import { expect, test, type Page } from "@playwright/test";
import { login, openTab, openWithTestData, switchUser } from "./helpers";

/** ページ全体が横に広がらず、横に動かさずに使える */
async function expectNoSideScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
}

test("AC-K06 スマートフォンの幅で、打刻、勤務表、申請、承認が使える", async ({
  page,
}) => {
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
  await expect(page.getByText("承認待ちの申請はありません。")).toBeVisible();
  await expectNoSideScroll(page);
});
