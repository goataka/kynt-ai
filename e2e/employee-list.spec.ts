import { expect, test, type Page } from "@playwright/test";
import { at, login, openTab, openWithTestData } from "./helpers";
import { pressRepeatedly } from "./press-repeatedly";

/*
 * 従業員の一覧。AC-H22
 * 利用者：人を登録し、変える人事・労務（P-02）
 */
const listOf = (page: Page) =>
  page
    .getByRole("table", { name: "従業員の一覧" })
    .or(page.getByRole("list", { name: "従業員の一覧" }));

async function openEmployees(page: Page) {
  await at(page, "2026-12-18T09:00");
  await openWithTestData(page);
  await login(page, "E002");
  await openTab(page, "従業員");
}

test(
  "AC-H22 横に動かさずに「変える」を押せ、押すと変える欄の初めが見える。スマートフォンでもはみ出さない",
  { tag: ["@UC-05", "@P-02"] },
  async ({ page }) => {
    await openEmployees(page);
    for (const [width, height, people] of [
      [1440, 900, 6],
      [1024, 900, 6],
      [393, 851, 3],
      [320, 740, 2],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => window.scrollTo(0, 0));
      const buttons = listOf(page).getByRole("button", { name: /を変える$/ });
      // 幅を変えると、表と1人ずつのまとまりが入れ替わるので、入れ替わるまで待つ
      await expect
        .poll(
          () =>
            buttons.evaluateAll(
              (all) =>
                all.filter((button) => {
                  const { left, top, width, height } =
                    button.getBoundingClientRect();
                  return (
                    document.elementFromPoint(
                      left + width / 2,
                      top + height / 2,
                    ) === button
                  );
                }).length,
            ),
          { message: `幅${width}` },
        )
        .toBeGreaterThanOrEqual(people);
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        ),
        `幅${width}`,
      ).toBe(0);
      // いちばん下の人で押しても、上に開いた欄の初めが見える
      await buttons.last().click();
      const form = page.getByRole("form", { name: /の変更$/ });
      await expect(form.locator("legend").first()).toBeInViewport();
      await expect(form.getByLabel("従業員の氏名（必須）")).toBeInViewport();
      await form.getByRole("button", { name: "やめる" }).click();
      await expect(buttons.last()).toBeInViewport();
    }
  },
);

test(
  "AC-H22 「変える」を同じ所で続けて押しても、開いた欄の値は変わらず、画面も移らない（D-091）",
  { tag: ["@UC-05", "@P-02"] },
  async ({ page }) => {
    test.setTimeout(120_000);
    await openEmployees(page);
    await pressRepeatedly(
      page,
      async () => ({
        保存: await page.evaluate(() =>
          Object.keys(localStorage)
            .filter((key) => key.endsWith("employees"))
            .map((key) => localStorage.getItem(key))
            .join(),
        ),
        入れた値: await page
          .getByRole("form", { name: "山本 さくらの変更" })
          .locator("input, select")
          .evaluateAll((fields) =>
            fields
              .map((field) =>
                field instanceof HTMLInputElement && field.type === "checkbox"
                  ? field.checked
                  : (field as HTMLInputElement).value,
              )
              .join(),
          ),
        画面:
          (await page
            .getByRole("heading", { level: 2 })
            .first()
            .textContent()) ?? "",
      }),
      () => openTab(page, "従業員"),
      async () => ({
        button: page.getByRole("button", { name: "E007を変える" }),
        // 欄が開いて、値が出る
        changed: ["入れた値"],
      }),
      [
        [320, 640],
        [393, 851],
        [1280, 700],
      ],
    );
  },
);

test(
  "AC-H22 「変える」で Enter を続けて押しても、開いた欄は保存されず、開いたまま残る（D-091）",
  { tag: ["@UC-05", "@P-02"] },
  async ({ page }) => {
    await openEmployees(page);
    const saved = () =>
      page.evaluate(() =>
        Object.keys(localStorage)
          .filter((key) => /(employees|auditLogs)$/.test(key))
          .map((key) => localStorage.getItem(key))
          .join(),
      );
    const before = await saved();
    await page.getByRole("button", { name: "E007を変える" }).focus();
    for (let count = 0; count < 4; count += 1) {
      await page.keyboard.press("Enter");
      await page.waitForTimeout(200);
    }
    await expect(
      page.getByRole("form", { name: "山本 さくらの変更" }),
    ).toBeFocused();
    expect(await saved()).toBe(before);
  },
);

test(
  "AC-H22 「やめる」と「入力を捨てて閉じる」を同じ所で続けて押しても、欄はまた開かない（D-091）",
  { tag: ["@UC-05", "@P-02"] },
  async ({ page }) => {
    test.setTimeout(120_000);
    await openEmployees(page);
    const form = page.getByRole("form", { name: /の変更$/ });
    for (const [width, height] of [
      [1440, 900],
      [1280, 700],
      [320, 740],
    ] as const) {
      await page.setViewportSize({ width, height });
      // 初め、途中、終わりの人。閉じた後に戻る所が変わり、押した所に来る人も変わる
      for (const id of ["E001", "E007", "E022", "E026", "E033", "E040"]) {
        const open = listOf(page).getByRole("button", {
          name: `${id}を変える`,
        });
        for (const edits of [false, true]) {
          await open.click();
          // 開いた直後に同じ所を押した分は受けない（上の守り）。読むためにマウスを動かしてから押す
          await page.mouse.move(0, 0);
          if (edits) {
            await form.getByLabel("従業員の氏名（必須）").fill("書きかけ");
            await form.getByRole("button", { name: "やめる" }).click();
          }
          const button = form.getByRole("button", {
            name: edits ? "入力を捨てて閉じる" : "やめる",
          });
          // 押せる所まで送り、動き終わってから、場所を測る
          await button.click({ trial: true });
          const box = (await button.boundingBox())!;
          const press = () =>
            page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
          const where = `幅${width} ${id}${edits ? " 書きかけ" : ""}`;
          await press();
          await expect(form, `${where} 1回目`).toHaveCount(0);
          await press();
          await page.waitForTimeout(150);
          await press();
          await page.waitForTimeout(150);
          await expect(form, `${where} 3回目`).toHaveCount(0);
          await page.mouse.move(0, 0);
        }
      }
    }
  },
);
