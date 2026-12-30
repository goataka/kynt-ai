import { expect, test } from "@playwright/test";
import {
  at,
  expectTimesheetFirstView,
  login,
  openTab,
  openWithTestData,
  switchUser,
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

test(
  "AC-K108 AC-K84 PC の幅で、要確認の日数を押すと最初の日の行に移り、次の Tab で「申請へ」に進む。操作の列は、表が枠より広くても右の端に見える",
  { tag: ["@UC-10", "@P-04"] },
  async ({ page }) => {
    // 状態の列までは入りきらない幅で見る
    await page.setViewportSize({ width: 1024, height: 600 });
    await at(page, "2026-12-18T08:55");
    await openWithTestData(page);
    await login(page, "E004");
    await openTab(page, "勤務表");
    const table = page.getByRole("table", { name: /さんの2026-12の勤務表/ });
    const scroll = page.locator(".table-scroll").filter({ has: table });
    expect(
      await scroll.evaluate((e) => e.scrollWidth - e.clientWidth),
    ).toBeGreaterThan(0);

    await page
      .getByRole("button", { name: /^要確認\d+日。最初の日へ動く$/ })
      .click();
    const request = table.getByRole("button", { name: /の申請へ$/ }).first();
    await expect(
      table.getByRole("row", { name: /要確認/ }).first(),
    ).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(request).toBeFocused();
    await expect(request).toBeInViewport({ ratio: 1 });
    // 左の日付の列とは重ならない
    const date = (await request
      .locator("xpath=ancestor::tr/td[1]")
      .boundingBox())!;
    expect((await request.boundingBox())!.x).toBeGreaterThan(
      date.x + date.width,
    );
  },
);

test(
  "AC-K46 期間が終わった月を PC の幅で開くと、月の確定のボタンが表より上にある",
  { tag: ["@UC-10", "@P-04"] },
  async ({ page }) => {
    await at(page, "2026-12-18T08:55");
    await openWithTestData(page);
    await login(page, "E004");
    await openTab(page, "勤務表");
    await page.getByLabel("月", { exact: true }).fill("2026-11");
    const table = page.getByRole("table", { name: /さんの2026-11の勤務表/ });
    const top = (await table.boundingBox())!.y;
    const print = page.getByRole("button", { name: "印刷用に開く" });
    await expect(print).toHaveCount(1);
    expect((await print.boundingBox())!.y).toBeLessThan(top);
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
      if (open) {
        // 締めと出力の列の設定は、「取り込みと設定」の中にある（AC-G24）
        if (tab === "締めと出力")
          await page.getByRole("button", { name: "取り込みと設定" }).click();
        await page.getByText(open, { exact: true }).click();
      }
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
              // セルの中の注意の文は長いので、折り返して読む（AC-K99）
              if (node.parentElement?.closest("p.hint")) continue;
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
  "AC-K69 自分の申請の一覧で、理由の文と「取り消す」のボタンが重ならない",
  { tag: ["@UC-03", "@P-02"] },
  async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 820 });
    await at(page, "2026-12-18T10:00");
    await openWithTestData(page);
    await login(page, "E004");
    await openTab(page, "申請");
    // 紹介ページの従業員の手順と同じく、理由を付けて残業を申請し、承認待ちの行を作る
    await page.getByLabel("申請の種類").selectOption({ label: "残業" });
    await page.getByLabel("時間", { exact: true }).fill("1");
    await page.getByLabel("理由").fill("月末の資料の準備");
    await page.getByRole("button", { name: "申請する", exact: true }).click();
    await expect(page.getByRole("status")).toHaveText("申請しました。");
    const rows = page
      .getByRole("list", { name: "自分の申請" })
      .getByRole("listitem")
      .filter({ has: page.getByRole("button", { name: "取り消す" }) });
    await expect(rows.first()).toBeVisible();
    // ボタンのすぐ前の文と、同じ行なら間が空き、行が変わるなら下にある（D-062）
    const touching = await rows.evaluateAll((list) =>
      list
        .filter((row) => {
          const button = row.querySelector(":scope > button");
          const before = button?.previousElementSibling;
          if (!button || !before) return false;
          // 文が2行に折れると、枠は行の幅いっぱいになる。文の終わりの行の矩形で比べる
          const rects = before.getClientRects();
          const text = rects[rects.length - 1];
          if (!text) return false;
          const box = button.getBoundingClientRect();
          const sameLine = box.top < text.bottom && text.top < box.bottom;
          return sameLine && box.left - text.right < 4;
        })
        .map((row) => row.textContent),
    );
    expect(touching).toEqual([]);
  },
);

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

test(
  "AC-K99 パソコンの幅で、シフトの表の注意の文は折り返し、表を横に動かさずにすべて読める",
  { tag: ["@UC-12", "@P-03", "@P-05"] },
  async ({ page }) => {
    await openWithTestData(page);
    await login(page, "E008");
    await openTab(page, "シフト");
    // 夜勤を続けて入れ、いちばん長い注意（連続の夜勤）を出す
    for (const day of ["01", "02", "03"]) {
      await page
        .getByLabel(`2026-12-${day}の勤務パターン`)
        .selectOption({ label: "夜勤（22:00から07:00）" });
    }
    await expect(
      page.getByRole("note", { name: "2026-12-03の連続の夜勤の注意" }),
    ).toBeVisible();
    const table = page.locator(".table-scroll", {
      has: page.getByRole("table", { name: /のシフト$/ }),
    });
    for (const width of [1280, 1024]) {
      await page.setViewportSize({ width, height: 900 });
      const { over, narrowest } = await table.evaluate((frame) => ({
        over: frame.scrollWidth - frame.clientWidth,
        narrowest: Math.min(
          ...[...frame.querySelectorAll("p.hint")].map(
            (note) => note.getBoundingClientRect().width,
          ),
        ),
      }));
      expect(over, `幅${width}px`).toBeLessThanOrEqual(1);
      // 1字ずつ縦に折れない
      expect(narrowest, `幅${width}px`).toBeGreaterThan(160);
    }
  },
);

test(
  "AC-K41 パソコンの低い画面でも、左の帯は1列に並び、右の外に隠れず、下に続きがある間は印が出る（D-096）",
  { tag: ["@P-02", "@P-08"] },
  async ({ page }) => {
    await openWithTestData(page);
    const nav = page.getByRole("navigation", { name: "画面の切り替え" });
    for (const id of ["E001", "E002"]) {
      if (id === "E001") await login(page, id);
      else await switchUser(page, id);
      for (const [width, height] of [
        [1366, 657],
        [1280, 600],
      ] as const) {
        await page.setViewportSize({ width, height });
        const list = await nav.evaluate((element) => {
          const right = element.getBoundingClientRect().right;
          return {
            over: element.scrollWidth - element.clientWidth,
            // 帯の下の端は、画面を動かす前から画面の中にある
            below: element.getBoundingClientRect().bottom > window.innerHeight,
            outside: [...element.querySelectorAll("button")]
              .filter((button) => button.getBoundingClientRect().right > right)
              .map((button) => button.textContent),
          };
        });
        expect(list, `${width}×${height} ${id}`).toEqual({
          over: 0,
          below: false,
          outside: [],
        });
        await expect(nav).toHaveAttribute("data-more-below", "true");
        await nav.evaluate((element) => {
          element.scrollTop = element.scrollHeight;
        });
        await expect(nav).not.toHaveAttribute("data-more-below");
        const last = nav.getByRole("button", { name: "勤務形態" });
        await expect(last).toBeInViewport({ ratio: 1 });
        await last.click();
        await expect(
          page.getByRole("heading", { level: 2, name: /勤務形態/ }),
        ).toBeVisible();
        await nav.getByRole("button", { name: "打刻" }).click();
        await nav.evaluate((element) => {
          element.scrollTop = 0;
        });
      }
    }
  },
);

test("AC-K46 広い画面でも、打刻の時刻と欄は、出勤のボタンと同じ中央にそろう", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await openWithTestData(page);
  await login(page, "E004");
  const centers = await page.locator(".punch").evaluate((punch) =>
    [".punch-clock", ".punch-state", ".punch-location", ".punch-buttons"].map(
      (selector) => {
        const box = punch.querySelector(selector)!.getBoundingClientRect();
        return Math.round((box.left + box.right) / 2);
      },
    ),
  );
  expect(new Set(centers).size, centers.join("、")).toBe(1);
});
