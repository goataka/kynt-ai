import { expect, test, type Page } from "@playwright/test";
import { login, openTab, openWithTestData, switchUser } from "./helpers";

/*
 * 守る条件（不具合 D-110、AC-B46、AC-E50）
 * 1. 承認された年次有給休暇の日の割り当てを外して保存すると、わけと次にすることが画面に出て、保存されない
 * 2. 会社の休日を足して、休暇の日が休日になると、お知らせと、休暇のタブの一覧に出る
 */

async function takeLeave(page: Page, id: string, date: string, boss: string) {
  await switchUser(page, id);
  await openTab(page, "申請");
  await page.getByLabel("申請の種類").selectOption({ label: "休暇" });
  await page.getByLabel("対象の日").fill(date);
  await page.getByRole("button", { name: "申請する", exact: true }).click();
  await expect(page.getByText("申請しました。")).toBeVisible();
  await switchUser(page, boss);
  await openTab(page, "承認");
  const row = page.locator("tr, li").filter({ hasText: "年次有給休暇" });
  await row.getByRole("button", { name: "承認する" }).first().click();
  await page.getByRole("button", { name: "承認を確定する" }).click();
  await expect(page.getByText("承認しました。", { exact: true })).toBeVisible();
}

test(
  "AC-B46 AC-E50 休暇の日の割り当ては外せず、会社の休日を足して休日になった休暇の日は、お知らせと一覧に出る",
  { tag: ["@UC-12", "@UC-04", "@P-02", "@P-03"] },
  async ({ page }) => {
    await openWithTestData(page);
    await login(page, "E002");
    await takeLeave(page, "E009", "2026-12-22", "E003");
    await takeLeave(page, "E004", "2026-12-22", "E003");

    await switchUser(page, "E002");
    await openTab(page, "シフト");
    await page
      .getByRole("grid", { name: "2026-12の全員の表" })
      .getByRole("row", { name: /^小林 亮/ })
      .getByRole("gridcell")
      .nth(21)
      .click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "なし" })
      .click();
    await page.getByRole("button", { name: "シフトを保存する" }).click();
    const reason = page.getByText(
      /2026-12-22（年次有給休暇）は、小林 亮さんの承認された休みの日です。/,
    );
    await expect(reason.first()).toBeInViewport({ ratio: 1 });
    if (process.env.SHOT)
      await page.screenshot({ path: `${process.env.SHOT}-shift.png` });
    // 保存していない変更を捨てる。ログインしたまま、保存した値に戻る
    await page.reload();

    await openTab(page, "会社のルール");
    await page.getByLabel("足す休日").fill("2026-12-22");
    await page.getByRole("button", { name: "休日を足す" }).click();
    await openTab(page, "休暇");
    await page.getByText("休んだことにならない休暇の日を探す").click();
    await expect(
      page
        .getByRole("list", { name: "休んだことにならない休暇の日" })
        .getByRole("listitem"),
    ).toHaveText(["田中 翔太（E004）：2026-12-22（年次有給休暇）、休日"]);
    if (process.env.SHOT)
      await page.screenshot({ path: `${process.env.SHOT}-list.png` });
    await page.getByRole("button", { name: /^お知らせ/ }).click();
    await expect(
      page.getByText(
        /田中 翔太（E004）の承認された年次有給休暇の日（2026-12-22）が、休日になっています。/,
      ),
    ).toBeVisible();
    if (process.env.SHOT)
      await page.screenshot({ path: `${process.env.SHOT}-notice.png` });
  },
);
