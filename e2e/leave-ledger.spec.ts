import { expect, test } from "@playwright/test";
import { at, login, openTab, openWithTestData } from "./helpers";

/**
 * 年次有給休暇の管理簿の「残り」が、ねらいの幅で隠れないかを量る。AC-E46
 * 利用者：人事・労務。だれに何日残っているかを、表を横に動かさずに見る
 */
test.describe("年次有給休暇の管理簿の残りが、横に動かさなくても見える", () => {
  // edge：枠の中に収まる所。whole は「残り」の列の右の端まで、start は日数の始まりだけ
  const cases = [
    { width: 1024, edge: "whole" },
    { width: 390, edge: "start" },
  ] as const;

  for (const { width, edge } of cases)
    test(
      `AC-E46 幅${width}pxで、${edge === "whole" ? "番号から残りまでがすべて" : "残りの日数の始まりが"}枠の中にある`,
      { tag: ["@UC-04", "@P-02"] },
      async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await at(page, "2026-12-18T08:55");
        await openWithTestData(page);
        await login(page, "E002");
        await openTab(page, /^休暇$/);
        const table = page.getByRole("table", {
          name: "年次有給休暇の管理簿",
        });
        // 「付与なし」の理由は長く、付与日数の列を広げる。それでも残りを押し出さない
        const rate = page.getByRole("group", { name: "基準日の出勤率" });
        await rate
          .getByRole("combobox", { name: "従業員" })
          .selectOption("E010");
        await rate
          .getByRole("combobox", { name: "基準日" })
          .selectOption("2026-10-01");
        await rate.getByLabel("全労働日（日）").fill("245");
        await rate.getByLabel("出勤した日（日）").fill("184");
        await rate.getByRole("button", { name: "出勤率を登録する" }).click();
        await expect(table).toContainText(
          "0日（出勤率75%が8割未満のため付与なし）",
        );
        const box = () =>
          table.evaluate((element) => {
            const frame = element.closest(".table-scroll")!;
            const { left, right } = frame.getBoundingClientRect();
            const headers = [...element.querySelectorAll("th")];
            const index = headers.findIndex((th) => th.textContent === "残り");
            const cells = [...element.querySelectorAll("tbody tr")].map(
              (row) => {
                const range = document.createRange();
                range.selectNodeContents(row.children[index]!);
                const text = range.getBoundingClientRect();
                return { left: text.left, right: text.right };
              },
            );
            return { left, right, scrolled: frame.scrollLeft, cells };
          });
        const { left, right, scrolled, cells } = await box();
        expect(scrolled).toBe(0);
        expect(cells.length).toBeGreaterThan(5);
        for (const cell of cells) {
          expect(cell.left).toBeGreaterThanOrEqual(left);
          // 始まりだけを見る時も、日数の2桁と「日」が入る広さ（48px）を見る
          expect(edge === "whole" ? cell.right : cell.left + 48).toBeLessThan(
            right,
          );
        }
      },
    );
});
