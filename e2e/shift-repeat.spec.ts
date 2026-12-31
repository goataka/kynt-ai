import { expect, test, type Page } from "@playwright/test";
import { at, login, openTab, openWithTestData } from "./helpers";
import { pressRepeatedly, wide, type Scene } from "./press-repeatedly";

/*
 * 守る条件（不具合 D-091、AC-B45）
 * 1. シフトのセルから選ぶ欄と、保存の帯は、同じ所を続けて押しても、最初の1回の分だけが変わる
 *    選ぶ：保存されず、ほかの人のセルも変わらない。閉じる：ほかの画面へ移らない。捨てる：確かめを読む前に捨てない
 * 2. 選ぶ欄は、画面や表を送った時と、キーボードの位置が欄の外へ出た時に閉じる
 */

/** 欄が画面の下から出る幅を2つと、セルの近くに出る幅。REPEAT_WIDE=1 で、ほかの幅も見る */
const sizes = [
  [320, 568],
  [393, 659],
  [1440, 900],
  ...(wide
    ? ([
        [360, 640],
        [390, 844],
      ] as const)
    : []),
] as const;

const cellOf = (page: Page, name: string, day: number) =>
  page
    .getByRole("grid", { name: "2026-12の全員の表" })
    .getByRole("row", { name: new RegExp(`^${name}`) })
    .getByRole("gridcell")
    .nth(day - 1);
const picker = (page: Page) => page.getByRole("dialog");
const bar = (page: Page) =>
  page.getByRole("group", { name: "保存していない変更" });

async function prepare(page: Page) {
  await at(page, "2026-12-15T09:00");
  await openWithTestData(page);
  await login(page, "E002");
  await openTab(page, "シフト");
}

/** 保存した割り当て、保存していない変更の数、選ぶ欄と確かめが開いているか、今の画面 */
async function statesOf(page: Page): Promise<Record<string, string>> {
  const saved = await page.evaluate(() =>
    Object.keys(localStorage)
      .filter((key) => key.endsWith("shiftAssignments"))
      .map((key) => localStorage.getItem(key))
      .join(),
  );
  const changes = await bar(page).allTextContents();
  return {
    保存: saved,
    変更: changes.join(),
    欄: String(await picker(page).count()),
    画面: await page
      .getByRole("heading", { level: 2 })
      .allTextContents()
      .then(String),
  };
}

async function pick(page: Page, name: string, day: number, pattern: RegExp) {
  await cellOf(page, name, day).click();
  await picker(page).getByRole("button", { name: pattern }).click();
}

const scenes: Readonly<Record<string, (page: Page) => Promise<Scene>>> = {
  "選ぶ欄の「閉じる」": async (page) => {
    await cellOf(page, "小林 亮", 16).click();
    return {
      button: picker(page).getByRole("button", { name: "閉じる" }),
      changed: [],
    };
  },
  "選ぶ欄の「遅番」": async (page) => {
    await cellOf(page, "小林 亮", 16).click();
    return {
      button: picker(page).getByRole("button", { name: /^遅番/ }),
      changed: ["変更"],
    };
  },
  "選ぶ欄の「なし」": async (page) => {
    await pick(page, "中島 結衣", 16, /^遅番/);
    await cellOf(page, "中島 結衣", 17).click();
    return {
      button: picker(page).getByRole("button", { name: "なし" }),
      changed: ["変更"],
    };
  },
  "帯の「変更を捨てる」": async (page) => {
    await pick(page, "小林 亮", 16, /^遅番/);
    return {
      button: bar(page).getByRole("button", { name: "変更を捨てる" }),
      // 確かめの文が出たまま残る
      changed: ["変更"],
    };
  },
};

for (const [name, openScene] of Object.entries(scenes))
  test(
    `AC-B45 ${name}を同じ所で続けて押しても、ほかの物は押されない（D-091）`,
    { tag: ["@UC-12", "@P-02"] },
    async ({ page }) => {
      test.setTimeout(240_000);
      await prepare(page);
      await pressRepeatedly(
        page,
        statesOf,
        () => openTab(page, "シフト"),
        openScene,
        sizes,
      );
    },
  );

for (const [width, height] of [
  [393, 659],
  [1440, 900],
] as const)
  test(
    `AC-B45 選ぶ欄は、画面を送った時と、Tab で外へ出た時に閉じ、保存した知らせは画面の中に出る（幅${width}）`,
    { tag: ["@UC-12", "@P-02"] },
    async ({ page }) => {
      await page.setViewportSize({ width, height });
      await prepare(page);
      const cell = cellOf(page, "小林 亮", 16);
      await cell.click();
      await expect(picker(page)).toBeVisible();
      await page.waitForTimeout(300);
      await expect(picker(page), "開く時に送った分では閉じない").toBeVisible();
      await page.evaluate(() => window.scrollBy(0, 60));
      await expect(picker(page)).toHaveCount(0);

      await cell.click();
      for (let n = 0; n < 12; n += 1) await page.keyboard.press("Tab");
      await expect(picker(page)).toHaveCount(0);

      await pick(page, "小林 亮", 16, /^遅番/);
      await page.getByRole("button", { name: "シフトを保存する" }).click();
      await expect(
        page.getByText(/小林 亮さんの2026-12のシフトを保存しました/),
      ).toBeInViewport({ ratio: 1 });
    },
  );
