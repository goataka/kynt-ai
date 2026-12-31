import { expect, test, type Page } from "@playwright/test";
import { at, login, openTab, openWithTestData } from "./helpers";
import { pressRepeatedly } from "./press-repeatedly";

/*
 * 守る条件（不具合 D-091、AC-K46、AC-K108）
 * 1. 上の「要確認」の日数を、マウスでもキーボードでも続けて押しても、欠勤も申請も決まらず、ほかの画面へ移らない
 * 2. 終わった月の「この月の勤務表を確定する」を同じ所で続けて押しても、確定せず、印刷用の画面へも移らない
 */

/** 欠勤と決めた日、申請、月の確定と、今の画面の見出し */
async function statesOf(page: Page) {
  const saved = await page.evaluate(() => {
    const read = (name: string) =>
      Object.keys(localStorage)
        .filter((key) => key.endsWith(name))
        .map((key) => localStorage.getItem(key))
        .join();
    return {
      欠勤: read("absenceDecisions"),
      申請: read("requests"),
      月の確定: read("monthlyCloses"),
    };
  });
  const heading = page.getByRole("heading", { level: 2 }).first();
  return { ...saved, 画面: (await heading.textContent()) ?? "" };
}

test(
  "AC-K46 終わった月の確定のボタンを同じ所で続けて押しても、確定せず、印刷用の画面へ移らない（D-091）",
  { tag: ["@UC-10", "@P-04"] },
  async ({ page }) => {
    test.setTimeout(180_000);
    await at(page, "2027-01-04T08:55");
    await openWithTestData(page);
    await login(page, "E004");
    const open = async () => {
      await openTab(page, "勤務表");
      await page.getByLabel("月", { exact: true }).fill("2026-12");
    };
    await open();
    await pressRepeatedly(
      page,
      statesOf,
      open,
      async () => ({
        button: page.getByRole("button", { name: "この月の勤務表を確定する" }),
        changed: [],
      }),
      [
        [962, 700],
        [1100, 800],
        [1280, 800],
        [1920, 1000],
      ],
    );
  },
);

for (const [id, width] of [
  ["E003", 1440],
  ["E002", 1024],
  ["E003", 393],
] as const)
  test(
    `AC-K108 要確認の日数をキーボードとマウスで続けて押しても、部下の欠勤が決まらない（${id}、${width}ピクセル）`,
    { tag: ["@UC-10", "@P-03", "@P-02"] },
    async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await at(page, "2026-12-18T09:00");
      await openWithTestData(page);
      await login(page, id);
      await openTab(page, "勤務表");
      await page.getByLabel("対象の人").selectOption("E006");
      const count = page.getByRole("button", {
        name: /^要確認\d+日。最初の日へ動く$/,
      });
      const before = await statesOf(page);
      for (const key of ["Enter", "Space"]) {
        await count.focus();
        for (let n = 0; n < 4; n += 1) await page.keyboard.press(key);
        expect(await statesOf(page), key).toEqual(before);
      }
      await count.scrollIntoViewIfNeeded();
      const box = (await count.boundingBox())!;
      for (let n = 0; n < 4; n += 1) {
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        await page.waitForTimeout(150);
      }
      expect(await statesOf(page), "マウス").toEqual(before);
    },
  );

test(
  "AC-A17 「欠勤にする」を同じ所で続けて押しても、欠勤に決まったまま、取り消されない（D-091）",
  { tag: ["@UC-10", "@P-03"] },
  async ({ page }) => {
    test.setTimeout(180_000);
    await at(page, "2026-12-18T09:00");
    await openWithTestData(page);
    await login(page, "E003");
    const open = async () => {
      await openTab(page, "勤務表");
      await page.getByLabel("対象の人").selectOption("E006");
    };
    await open();
    await pressRepeatedly(
      page,
      statesOf,
      open,
      async () => {
        const absent = page.getByRole("button", {
          name: "2026-12-10を欠勤にする",
        });
        // スマートフォンの幅では、行を開いてから押す（AC-K109）
        if (!(await absent.isVisible()))
          await page
            .getByRole("listitem")
            .filter({ hasText: "2026-12-10" })
            .getByRole("button")
            .click();
        return { button: absent, changed: ["欠勤"] };
      },
      [
        [393, 700],
        [1280, 800],
      ],
    );
    // キーボードの Enter を続けて押した時
    await page.reload();
    await open();
    const absent = page.getByRole("button", { name: "2026-12-11を欠勤にする" });
    await absent.focus();
    for (let n = 0; n < 2; n += 1) await page.keyboard.press("Enter");
    await expect(
      page.getByRole("button", { name: "2026-12-11の欠勤を取り消す" }),
    ).toBeVisible();
  },
);
