import { expect, test, type Page } from "@playwright/test";
import {
  buttonNames,
  login,
  openTab,
  openWithTestData,
  switchUser,
  eachView,
} from "./helpers";

/**
 * 中の文字と決めた最小の高さより、縦に伸びているボタンを返す
 * 横の欄の高さに引かれて伸びるので、折りたたみをすべて開いてから測る
 */
async function stretchedButtons(page: Page) {
  return page.evaluate(() => {
    for (const details of document.querySelectorAll("main details"))
      (details as HTMLDetailsElement).open = true;
    return [...document.querySelectorAll("main button")].flatMap((button) => {
      const height = button.getBoundingClientRect().height;
      if (height === 0) return [];
      const style = getComputedStyle(button);
      const range = document.createRange();
      range.selectNodeContents(button);
      const needed =
        range.getBoundingClientRect().height +
        parseFloat(style.paddingTop) +
        parseFloat(style.paddingBottom) +
        parseFloat(style.borderTopWidth) +
        parseFloat(style.borderBottomWidth);
      const expected = Math.max(needed, parseFloat(style.minHeight) || 0);
      // 文字の行の高さの分の差は許す
      return height > expected + 10
        ? [
            `「${button.textContent}」${Math.round(height)}px（中身は${Math.round(expected)}px）`,
          ]
        : [];
    });
  });
}

test(
  "AC-K101 パソコンの幅で、ボタンは横の欄の高さまで縦に伸びない（D-089）",
  { tag: ["@UC-05", "@P-02", "@P-03", "@P-04"] },
  async ({ page }) => {
    await openWithTestData(page);
    const widths = [1280, 1024, 768] as const;
    await page.setViewportSize({ width: widths[0], height: 800 });
    const nav = page.getByRole("navigation", { name: "画面の切り替え" });
    const stretched: string[] = [];
    let measured = 0;
    await login(page, "E003");
    for (const id of ["E003", "E002", "E001"]) {
      if (id !== "E003") await switchUser(page, id);
      const tabs = (await buttonNames(nav.getByRole("button"))).map((name) =>
        name.replace(/（\d+件）$/, ""),
      );
      for (const tab of tabs) {
        await openTab(page, tab);
        // 欄の折り返し方で、ボタンが高い欄と同じ行に来るかが変わるので、幅を変えて測る
        await eachView(page, tab, async (view) => {
          for (const width of widths) {
            await page.setViewportSize({ width, height: 800 });
            const found = await stretchedButtons(page);
            stretched.push(
              ...found.map((text) => `幅${width} ${id} ${view}${text}`),
            );
          }
        });
        await page.setViewportSize({ width: widths[0], height: 800 });
        // もとの不具合のあった所を、開いて測っていることを確かめる
        if (tab === "シフト") {
          await expect(
            page.getByRole("button", {
              name: "曜日ごとのパターンをこの月に入れる",
            }),
          ).toBeVisible();
          measured += 1;
        }
      }
    }
    expect(measured).toBe(3);
    expect(stretched).toEqual([]);
  },
);

test(
  "AC-K103 入力の画面で、欄の左の端が、すぐ上の欄の名前とそろう（新-90）",
  { tag: ["@UC-05", "@UC-10", "@P-02", "@P-03", "@P-04"] },
  async ({ page }) => {
    await openWithTestData(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    const nav = page.getByRole("navigation", { name: "画面の切り替え" });
    const shifted: string[] = [];
    let fields = 0;
    await login(page, "E004");
    for (const id of ["E004", "E003", "E002", "E001"]) {
      if (id !== "E004") await switchUser(page, id);
      const tabs = (await buttonNames(nav.getByRole("button"))).map((name) =>
        name.replace(/（\d+件）$/, ""),
      );
      for (const tab of tabs) {
        await openTab(page, tab);
        await eachView(page, tab, async (view) => {
          const found = await page.evaluate(() => {
            for (const details of document.querySelectorAll("main details"))
              (details as HTMLDetailsElement).open = true;
            return [...document.querySelectorAll("main label")].flatMap(
              (label) => {
                const field = label.querySelector(
                  "input:not([type=checkbox], [type=radio]), select, textarea",
                );
                const words = document.createRange();
                words.selectNodeContents(label.firstChild!);
                const name = words.getBoundingClientRect();
                const box = field?.getBoundingClientRect();
                // 名前の下にある欄だけを見る。横に並ぶ欄は、名前との間を空ける
                // 打刻の「場所の名前」は、大きい時計と一緒に、名前も欄もまん中にそろえているので除く
                return box === undefined ||
                  label.closest(".punch-location") !== null ||
                  box.width === 0 ||
                  box.top < name.bottom - 2
                  ? []
                  : [{ name: label.textContent, gap: box.left - name.left }];
              },
            );
          });
          fields += found.length;
          shifted.push(
            ...found
              .filter(({ gap }) => Math.abs(gap) > 1)
              .map(({ name, gap }) => `${id} ${view}「${name}」${gap}px`),
          );
        });
      }
    }
    // 欄を1つも測れないと確かめにならない
    expect(fields).toBeGreaterThan(50);
    expect(shifted).toEqual([]);
  },
);

test(
  "AC-K105 スマートフォンの幅で、給与向けのCSVの列の見出しの文字が、欄の中で切れない（新-91）",
  { tag: ["@UC-07", "@P-09"] },
  async ({ page }) => {
    await openWithTestData(page);
    await page.setViewportSize({ width: 360, height: 740 });
    await login(page, "E030");
    await openTab(page, "締めと出力");
    await page.getByRole("button", { name: "取り込みと設定" }).click();
    await page.getByText("給与向けのCSVの列の並びと見出し").click();
    const labels = page.getByLabel(/^列「.*」の見出し$/);
    await expect(labels.first()).toBeVisible();
    const found = await labels.evaluateAll((fields) =>
      (fields as HTMLInputElement[]).map((field) => ({
        value: field.value,
        cut: field.scrollWidth > field.clientWidth,
      })),
    );
    expect(found.length).toBeGreaterThan(10);
    expect(found.every(({ value }) => value !== "")).toBe(true);
    expect(found.filter(({ cut }) => cut)).toEqual([]);
    // 並びのボタンが見える所まで表を動かしても、どの行かが分かるよう、列の名前が隠れずに見える
    const table = page.getByRole("table").filter({ has: labels.first() });
    const hidden = await table.evaluate((element) => {
      element.parentElement!.scrollLeft = element.scrollWidth;
      return [...element.querySelectorAll("tbody tr")].flatMap((row) => {
        const name = row.querySelector("label")!;
        const words = document.createRange();
        words.selectNodeContents(name.lastChild!);
        const box = words.getBoundingClientRect();
        const down = row.querySelector("td:last-child button:last-child")!;
        const arrow = down.getBoundingClientRect();
        // 名前の左の端とまん中と右の端が、ほかの物に隠れていない
        const seen = [box.left + 1, (box.left + box.right) / 2, box.right - 1]
          .map((x) => {
            row.scrollIntoView({ block: "center" });
            const now = words.getBoundingClientRect();
            const top = document.elementFromPoint(x, now.top + now.height / 2);
            return top !== null && name.contains(top);
          })
          .every(Boolean);
        return seen && arrow.right <= window.innerWidth
          ? []
          : [name.textContent];
      });
    });
    expect(hidden).toEqual([]);
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
  },
);
