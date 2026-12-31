import { expect, test, type Page } from "@playwright/test";
import { login, openTab, openWithTestData, switchUser } from "./helpers";
import { pressRepeatedly } from "./press-repeatedly";

/*
 * 自分の申請の一覧と、差し戻された申請の「直して出し直す」（AC-D38）
 * 1. どの幅でも、1件の中の欄が重ならず、横にはみ出さず、ボタンが見える
 * 2. 続けて押しても、直す前の中身のまま申請されない
 * 3. 日を直して出し直しても、差し戻された件数から外れ、前の申請は差し戻しのまま残る
 */

const comment = "日が違います。確かめて、もう一度出してください";
const mine = (page: Page) =>
  page.getByRole("list", { name: "自分の申請" }).getByRole("listitem");
const resubmitButton = (page: Page) =>
  page.getByRole("button", { name: "直して出し直す" });

/** 従業員（E010）の残業を、上長（E001）が差し戻した所から始める */
async function prepareReturned(page: Page) {
  await openWithTestData(page);
  await login(page, "E010");
  await openTab(page, "申請");
  await page.getByLabel("申請の種類").selectOption({ label: "残業" });
  await page.getByLabel("対象の日").fill("2026-12-10");
  await page.getByLabel("時間", { exact: true }).fill("2");
  await page.getByLabel("理由").fill("月末の資料の準備");
  await page.getByRole("button", { name: "申請する", exact: true }).click();
  await expect(mine(page).first()).toContainText("承認待ち");
  await switchUser(page, "E001");
  await openTab(page, "承認");
  await page.getByRole("button", { name: "差し戻す" }).first().click();
  await page.getByLabel("本人に伝えること（必須）").fill(comment);
  await page.getByRole("button", { name: "差し戻しを確定する" }).click();
  await switchUser(page, "E010");
  await openTab(page, "申請");
  // 承認待ちの行も並べて見る
  await page.getByLabel("対象の日").fill("2026-12-11");
  await page.getByLabel("理由").fill("棚卸し");
  await page.getByRole("button", { name: "申請する", exact: true }).click();
  await expect(resubmitButton(page)).toBeVisible();
}

const requestsOf = (page: Page) =>
  page.evaluate(() =>
    Object.fromEntries(
      Object.keys(localStorage)
        .filter((key) => key.endsWith("requests"))
        .flatMap((key) => JSON.parse(localStorage.getItem(key)!))
        .map((r) => [r.id, `${r.targetDate} ${r.status}`]),
    ),
  ) as Promise<Record<string, string>>;

test(
  "AC-D38 自分の申請は、どの幅でも欄が重ならず、横にはみ出さず、ボタンが見える",
  { tag: ["@UC-09", "@P-04"] },
  async ({ page }) => {
    await prepareReturned(page);
    for (const width of [320, 360, 393, 768, 1024, 1279, 1280, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      const problems = await page.evaluate(() => {
        const found: string[] = [];
        const root = document.documentElement;
        if (root.scrollWidth > root.clientWidth) found.push("ページが横に動く");
        const rows = document.querySelectorAll(".own-request-rows > li");
        for (const row of rows) {
          const box = row.getBoundingClientRect();
          const cells = [...row.children]
            .filter((cell) => !cell.classList.contains("sr-only"))
            .map((cell) => cell.getBoundingClientRect())
            .filter((cell) => cell.width > 0);
          for (const [i, a] of cells.entries()) {
            if (a.left < box.left || a.right > box.right + 0.5)
              found.push(`はみ出し ${row.textContent}`);
            for (const b of cells.slice(i + 1))
              if (
                a.left < b.right - 1 &&
                b.left < a.right - 1 &&
                a.top < b.bottom - 1 &&
                b.top < a.bottom - 1
              )
                found.push(`重なり ${row.textContent}`);
          }
        }
        return found;
      });
      expect(problems, `幅${width}`).toEqual([]);
      await resubmitButton(page).scrollIntoViewIfNeeded();
      await expect(resubmitButton(page)).toBeInViewport({ ratio: 1 });
      // 広い幅では、欄の右に一覧が並ぶ
      const form = (await page.locator("form").first().boundingBox())!;
      const list = (await page.locator(".own-requests").boundingBox())!;
      expect(list.x > form.x + form.width, `幅${width}の並び`).toBe(
        width >= 1280,
      );
    }
  },
);

test(
  "AC-D38 「直して出し直す」を続けて押しても、申請されず、取り消されない",
  { tag: ["@UC-09", "@P-04"] },
  async ({ page }) => {
    test.setTimeout(120_000);
    await prepareReturned(page);
    await pressRepeatedly(
      page,
      requestsOf,
      () => openTab(page, "申請"),
      async () => ({ button: resubmitButton(page), changed: [] }),
      [
        [320, 640],
        [393, 851],
        [1280, 700],
      ],
    );
  },
);

test(
  "AC-D38 「直して出し直す」で Enter を続けて押しても、直す前の中身のまま申請されない",
  { tag: ["@UC-09", "@P-04"] },
  async ({ page }) => {
    await prepareReturned(page);
    const before = await requestsOf(page);
    await resubmitButton(page).focus();
    for (let count = 0; count < 4; count += 1) {
      await page.keyboard.press("Enter");
      await page.waitForTimeout(200);
    }
    await expect(
      page.getByRole("group", { name: "出し直す申請" }),
    ).toBeFocused();
    expect(await requestsOf(page)).toEqual(before);
  },
);

test(
  "AC-D38 差し戻された申請を、日を直して出し直すと、件数から外れ、前の申請は差し戻しのまま残る",
  { tag: ["@UC-09", "@P-04"] },
  async ({ page }) => {
    await prepareReturned(page);
    const before = await requestsOf(page);
    await page.setViewportSize({ width: 393, height: 851 });
    await resubmitButton(page).click();
    const note = page.getByRole("group", { name: "出し直す申請" });
    await expect(note).toBeInViewport({ ratio: 1 });
    await expect(note).toContainText(comment);
    await expect(page.getByLabel("時間", { exact: true })).toHaveValue("2");
    await expect(page.getByLabel("理由")).toHaveValue("月末の資料の準備");
    // 続けて押しを受けない間が過ぎるのを待たず、欄を直してから押す
    await page.getByLabel("対象の日").fill("2026-12-09");
    await page.getByRole("button", { name: "申請する", exact: true }).click();
    await expect(page.getByText("申請しました。")).toBeVisible();
    await expect(note).toBeHidden();
    await expect(resubmitButton(page)).toBeHidden();
    const after = await requestsOf(page);
    for (const [id, state] of Object.entries(before))
      expect(after[id]).toBe(state);
    expect(Object.keys(after)).toHaveLength(Object.keys(before).length + 1);
    await expect(
      page.getByRole("button", { name: "申請（差し戻し1件）" }),
    ).toBeHidden();
  },
);

for (const by of ["マウス", "Enter"] as const)
  test(
    `AC-D38 AC-D39 出し直す時に「申請する」を${by}で続けて押しても、出し直しは1件だけで、前の申請は差し戻しのまま残る（D-106）`,
    { tag: ["@UC-09", "@P-04"] },
    async ({ page }) => {
      await prepareReturned(page);
      const saved = await page.evaluate(() => JSON.stringify(localStorage));
      const before = await requestsOf(page);
      for (const [width, height] of [
        [320, 640],
        [393, 851],
        [1280, 700],
        [1440, 900],
      ] as const) {
        await page.setViewportSize({ width, height });
        await page.evaluate((text) => {
          localStorage.clear();
          for (const [key, value] of Object.entries(JSON.parse(text)))
            localStorage.setItem(key, String(value));
        }, saved);
        await page.reload();
        await openTab(page, "申請");
        await resubmitButton(page).click();
        await page.getByLabel("対象の日").fill("2026-12-09");
        const button = page.getByRole("button", {
          name: "申請する",
          exact: true,
        });
        await button.click({ trial: true });
        const box = (await button.boundingBox())!;
        await button.focus();
        for (let count = 0; count < 4; count += 1) {
          if (by === "Enter") await page.keyboard.press("Enter");
          else
            await page.mouse.click(
              box.x + box.width / 2,
              box.y + box.height / 2,
            );
          await page.waitForTimeout(150);
        }
        const after = await requestsOf(page);
        expect(Object.keys(after), `幅${width}`).toHaveLength(
          Object.keys(before).length + 1,
        );
        for (const [id, state] of Object.entries(before))
          expect(after[id]).toBe(state);
      }
    },
  );
