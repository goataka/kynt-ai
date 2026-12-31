import { expect, test, type Page } from "@playwright/test";
import { at, login, openTab, openWithTestData } from "./helpers";
import { pressRepeatedly } from "./press-repeatedly";

/*
 * 人事・労務の休暇のタブの、全員の年5日の取得と残り。AC-E47
 * 利用者：年5日に足りない人を、期限の前に見つけて時季を指定する人事・労務（P-02）
 */
const heading = "全員の年5日の取得と残り";

async function openLeave(page: Page) {
  await at(page, "2026-12-18T09:00");
  await openWithTestData(page);
  await login(page, "E002");
  await openTab(page, /^休暇$/);
}

test(
  "AC-E47 初めの画面に足りない人が並び、横に動かさずに「時季指定へ」を押せる。スマートフォンでは1人が1つのまとまりになり、はみ出さない",
  { tag: ["@UC-04", "@P-02"] },
  async ({ page }) => {
    await openLeave(page);
    for (const [width, height, people] of [
      [1440, 900, 8],
      [1100, 900, 8],
      [768, 900, 5],
      [393, 851, 2],
      [320, 740, 1],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => window.scrollTo(0, 0));
      const list =
        width > 600
          ? page.getByRole("table", { name: heading })
          : page.getByRole("list", { name: heading });
      await expect(list).toBeVisible();
      // ボタンのまん中を押せる（枠の外や、画面の下の帯の裏に隠れていない）人の数
      const pressable = await list
        .getByRole("button", { name: /の時季指定へ$/ })
        .evaluateAll(
          (buttons) =>
            buttons.filter((button) => {
              const { left, top, width, height } =
                button.getBoundingClientRect();
              return (
                document.elementFromPoint(
                  left + width / 2,
                  top + height / 2,
                ) === button
              );
            }).length,
        );
      expect(pressable, `幅${width}`).toBeGreaterThanOrEqual(people);
      // 右の端に留めた操作の列が、残りの日数を隠さない
      if (width >= 1100)
        expect(
          await list.evaluate((table) => {
            const row = table.querySelector("tbody tr")!;
            const [remaining, action] = [".num", ".action-column"].map((name) =>
              row.querySelector(name)!.getBoundingClientRect(),
            );
            return action!.left - remaining!.right;
          }),
          `幅${width}`,
        ).toBeGreaterThanOrEqual(0);
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        ),
        `幅${width}`,
      ).toBe(0);
    }
  },
);

test(
  "AC-E47 表の「時季指定へ」から日と意見を入れて指定すると、その人の「あと」に予定が付く",
  { tag: ["@UC-04", "@P-02"] },
  async ({ page }) => {
    await openLeave(page);
    const row = page
      .getByRole("table", { name: heading })
      .getByRole("row", { name: /山本 さくら/ });
    await expect(row).toContainText("あと4日");
    await row.getByRole("button", { name: "山本 さくらの時季指定へ" }).click();
    const date = page.getByLabel("指定する日");
    await expect(
      page.getByRole("group", { name: "時季を指定する" }),
    ).toBeFocused();
    await expect(date).toBeInViewport({ ratio: 1 });
    await date.fill("2027-02-02");
    await page
      .getByLabel("本人の意見", { exact: true })
      .fill("2月の初めなら差し支えない");
    await page.getByRole("button", { name: "時季を指定する" }).click();
    await expect(
      page.getByText("E007の2027-02-02を、年次有給休暇の日に指定しました。"),
    ).toBeVisible();
    await expect(row).toContainText("あと4日（予定1日）");
  },
);

test(
  "AC-E47 「時季指定へ」を同じ所で続けて押しても、休暇の指定も取り消しもされず、画面も移らない（D-091）",
  { tag: ["@UC-04", "@P-02"] },
  async ({ page }) => {
    test.setTimeout(120_000);
    await openLeave(page);
    await pressRepeatedly(
      page,
      async () => ({
        申請: await page.evaluate(() =>
          Object.keys(localStorage)
            .filter((key) => key.endsWith("requests"))
            .map((key) => localStorage.getItem(key))
            .join(),
        ),
        画面:
          (await page
            .getByRole("heading", { level: 2 })
            .first()
            .textContent()) ?? "",
      }),
      () => openTab(page, /^休暇$/),
      async () => ({
        button: page.getByRole("button", { name: "山本 さくらの時季指定へ" }),
        changed: [],
      }),
      [
        [320, 640],
        // 移った後に押した所へ、ページの下の説明書へのリンクが来る高さ。851 は CI の文字の幅で来た（#717）
        [320, 940],
        [393, 851],
        [1280, 700],
      ],
    );
  },
);

test(
  "AC-E47 書きかけの指定がある時に「時季指定へ」で Enter を続けて押しても、指定は決まらない（D-091）",
  { tag: ["@UC-04", "@P-02"] },
  async ({ page }) => {
    await openLeave(page);
    const requests = () =>
      page.evaluate(() =>
        Object.keys(localStorage)
          .filter((key) => key.endsWith("requests"))
          .map((key) => localStorage.getItem(key))
          .join(),
      );
    const button = page.getByRole("button", {
      name: "山本 さくらの時季指定へ",
    });
    await button.click();
    await page.getByLabel("指定する日").fill("2027-02-02");
    await page.getByLabel("本人の意見", { exact: true }).fill("差し支えない");
    const before = await requests();
    for (const width of [320, 393, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await button.focus();
      for (let count = 0; count < 4; count += 1) {
        await page.keyboard.press("Enter");
        await page.waitForTimeout(200);
      }
      expect(await requests(), `幅${width}`).toBe(before);
      await expect(page.getByLabel("指定する日")).toHaveValue("2027-02-02");
      await expect(page.getByRole("alert")).toHaveCount(0);
    }
  },
);

test(
  "AC-E47 期限の日は、残り0日間でなく「今日まで」と出る",
  { tag: ["@UC-04", "@P-02"] },
  async ({ page }) => {
    await openLeave(page);
    await at(page, "2027-09-30T09:00");
    await page.reload();
    await openTab(page, /^休暇$/);
    const row = page
      .getByRole("table", { name: heading })
      .getByRole("row", { name: /山本 さくら/ });
    await expect(row).toContainText("2027-09-30まで 今日まで");
  },
);
