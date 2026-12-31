import { expect, test, type Page } from "@playwright/test";
import { at, login, openTab, openWithTestData } from "./helpers";

/*
 * 状況のタブの、今日の出勤の状況。AC-M09
 * 利用者：始業の後に、だれがまだ来ていないかを確かめる上長（P-03）と人事・労務（P-02）
 */
const title = /の出勤の状況$/;

async function openStatus(page: Page) {
  await at(page, "2026-12-18T11:00");
  await openWithTestData(page);
  await login(page, "E002");
  await openTab(page, "状況");
}

test(
  "AC-M09 初めの画面に、始業を過ぎた人が横に動かさずに見える。スマートフォンでは1人が1つのまとまりになり、はみ出さない",
  { tag: ["@UC-07", "@P-03"] },
  async ({ page }) => {
    await openStatus(page);
    for (const [width, height, people] of [
      [1440, 900, 3],
      [1100, 900, 3],
      [768, 900, 3],
      [393, 851, 2],
      [320, 740, 1],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => window.scrollTo(0, 0));
      const list =
        width > 600
          ? page.getByRole("table", { name: title })
          : page.getByRole("list", { name: title });
      await expect(list).toBeVisible();
      // 印のまん中が、枠の外や画面の下の帯の裏に隠れていない人の数
      const seen = await list
        .getByText("始業を過ぎた", { exact: true })
        .evaluateAll(
          (marks) =>
            marks.filter((mark) => {
              const box = mark.getBoundingClientRect();
              return (
                document.elementFromPoint(
                  box.left + box.width / 2,
                  box.top + box.height / 2,
                ) === mark
              );
            }).length,
        );
      expect(seen, `幅${width}`).toBeGreaterThanOrEqual(people);
      // 6つの人数が、横に動かさずに全部見える
      const counts = await page
        .getByRole("group", { name: "今の状況で絞る" })
        .getByRole("button")
        .evaluateAll((buttons) =>
          buttons.map((button) => {
            const { left, right } = button.getBoundingClientRect();
            return left >= 0 && right <= document.documentElement.clientWidth;
          }),
        );
      expect(counts, `幅${width}`).toEqual(Array(6).fill(true));
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        ),
        `幅${width}`,
      ).toBe(0);
      if (width > 600)
        expect(
          await list.evaluate(
            (table) =>
              table.scrollWidth -
              (table.closest(".table-scroll")?.clientWidth ?? 0),
          ),
          `幅${width}の表`,
        ).toBeLessThanOrEqual(0);
    }
  },
);

test(
  "AC-M09 人数を押して絞り、名前から勤務表を開いて戻ると、絞ったままその名前に戻る",
  { tag: ["@UC-07", "@P-03"] },
  async ({ page }) => {
    await openStatus(page);
    const notYet = page
      .getByRole("group", { name: "今の状況で絞る" })
      .getByRole("button", { name: /^未出勤/ });
    await notYet.click();
    const name = page
      .getByRole("table", { name: title })
      .getByRole("button", { name: "田中 翔太（E004）" });
    await name.click();
    await expect(
      page.getByRole("region", { name: "勤務表" }).getByLabel("対象の人"),
    ).toHaveValue("E004");
    await page.getByRole("button", { name: "状況に戻る" }).click();
    await expect(name).toBeFocused();
    await expect(notYet).toHaveAttribute("aria-pressed", "true");
  },
);
