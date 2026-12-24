import { expect, test } from "@playwright/test";
import {
  at,
  expectTimesheetFirstView,
  login,
  openTab,
  openWithTestData,
} from "./helpers";

test(
  "AC-K46 PC の幅で勤務表を開くと、動かさずに今月の合計と日の行が5行見え、確定のボタンは表の後ろにある",
  { tag: ["@UC-10", "@UC-11", "@P-04", "@P-05"] },
  async ({ page }) => {
    await at(page, "2026-12-18T08:55");
    await openWithTestData(page);
    await login(page, "E004");
    await expectTimesheetFirstView(page, 5);
  },
);

test.describe("AC-K56 パソコンの幅で、表の行が1字ずつ縦に折れない", () => {
  // 左の帯で本文が狭くなり、表が縦に折れた不具合（D-020）を繰り返さないため、表のある画面をまとめて見る
  test.use({ viewport: { width: 1100, height: 900 } });

  // open：開いてから見る折りたたみ。開いた時だけ置く表も折れないかを見る（AC-G16）
  const screens: readonly { id: string; tab: string; open?: string }[] = [
    { id: "E004", tab: "勤務表" },
    { id: "E008", tab: "シフト" },
    { id: "E001", tab: "締めと出力" },
    {
      id: "E001",
      tab: "締めと出力",
      open: "給与向けのCSVの列の並びと見出し",
    },
    { id: "E001", tab: "従業員" },
    { id: "E001", tab: "監査ログ" },
    // 列が増えた年休の管理簿が枠に入っておらず、名前が縦に折れた（D-061）
    { id: "E002", tab: "休暇" },
  ];

  for (const { id, tab, open } of screens) {
    test(`${tab}${open ? `の${open}` : ""}（${id}）`, async ({ page }) => {
      await at(page, "2026-12-18T08:55");
      await openWithTestData(page);
      await login(page, id);
      await openTab(page, tab);
      if (open) await page.getByText(open, { exact: true }).click();
      const cells = page.locator(".table-scroll td");
      await expect(cells.first()).toBeVisible();
      // 表の中の文字が2行以上に分かれているセルを数える
      const wrapped = await cells.evaluateAll((list) =>
        list
          .filter((cell) => {
            const walker = document.createTreeWalker(
              cell,
              NodeFilter.SHOW_TEXT,
            );
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
              if (node.textContent?.trim() === "") continue;
              const range = document.createRange();
              range.selectNodeContents(node);
              const tops = new Set(
                [...range.getClientRects()].map((rect) => Math.round(rect.top)),
              );
              if (tops.size > 1) return true;
            }
            return false;
          })
          .map((cell) => cell.textContent),
      );
      expect(wrapped).toEqual([]);
    });
  }
});

test(
  "AC-G06 暗い配色の端末で印刷しても、勤務表は白地に黒の文字になる",
  { tag: ["@UC-10", "@P-02"] },
  async ({ page }) => {
    await at(page, "2026-12-18T08:55");
    await openWithTestData(page);
    await login(page, "E004");
    await openTab(page, "勤務表");
    await page.getByRole("button", { name: "印刷用に開く" }).click();
    await page.emulateMedia({ media: "print", colorScheme: "dark" });
    const printable = page.locator(".printable");
    await expect(printable).toHaveCSS("color", "rgb(27, 35, 41)");
    await expect(printable).toHaveCSS("background-color", "rgb(255, 255, 255)");
  },
);
