import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  at,
  buttonNames,
  eachView,
  confirmMonthProceed,
  expectTimesheetFirstView,
  login,
  logScreenshot,
  openTab,
  openWithTestData,
  switchUser,
  useBoldCapableFont,
} from "./helpers";

/** ページ全体が横に広がらず、横に動かさずに使える */
async function expectNoSideScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
}

test(
  "AC-K06 AC-K25 スマートフォンの幅で、打刻、勤務表、申請、承認が使える",
  { tag: ["@UC-08", "@UC-11", "@P-04", "@P-05"] },
  async ({ page }) => {
    await openWithTestData(page);
    await login(page, "E010");
    await expectNoSideScroll(page);

    await page.getByRole("button", { name: "出勤" }).click();
    await expect(
      page.getByRole("list", { name: "今日の打刻" }).getByText(/出勤/),
    ).toBeVisible();

    await openTab(page, "勤務表");
    await expect(page.getByRole("heading", { name: "勤務表" })).toBeVisible();
    await expectNoSideScroll(page);

    await openTab(page, "申請");
    await page.getByLabel("理由", { exact: true }).fill("月末の締め");
    await page.getByRole("button", { name: "申請する", exact: true }).click();
    await expectNoSideScroll(page);

    await switchUser(page, "E001");
    await openTab(page, "承認（1件）");
    await page.getByRole("button", { name: "承認する" }).click();
    await page.getByRole("button", { name: "承認を確定する" }).click();
    await expect(page.getByText("承認待ちの申請はありません。")).toBeVisible();
    await expectNoSideScroll(page);
  },
);

test("紹介ページは、スマートフォンの幅で横に動かさずに読める", async ({
  page,
}) => {
  await page.goto("./");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expectNoSideScroll(page);
});

test("リリース情報とログインの前の画面は、スマートフォンの幅で横に動かさずに読める", async ({
  page,
}) => {
  await page.goto("./about/releases/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expectNoSideScroll(page);
  await page.goto("./app/");
  // 従業員がまだいない時は、ログインの欄を出さず「はじめに」を出す（AC-K47）
  await expect(page.getByRole("heading", { name: "はじめに" })).toBeVisible();
  await expectNoSideScroll(page);
});

test("紹介ページに載せる、スマートフォンでの打刻の画像を撮る", async ({
  page,
}) => {
  // 試しのデータ（架空の会社と人）で撮る。手順は e2e/about-screenshots.spec.ts
  await at(page, "2026-12-18T08:55");
  await openWithTestData(page);
  await login(page, "E004");
  await expect(
    page.getByRole("heading", { name: "打刻", exact: true }),
  ).toBeVisible();
  // ログインの後に下へ動いていることがあるので、画面の上から撮る
  await useBoldCapableFont(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: "test-results/about-images/punch-phone.png" });
  // 紹介ページの画像の大きさ（540×1099）は Pixel 7 の幅と高さで決めてあるため、iPhone の回はログに出さない
  if (test.info().project.name === "スマートフォン") {
    await logScreenshot(page, "about-punch-phone", "png");
  }
});

for (const [width, height] of [
  [320, 568],
  [390, 844],
] as const)
  test(
    `AC-K32 狭い幅で、キーボードで打刻すると、今日の打刻の見出しが下の帯に隠れず見える：${width}×${height}`,
    { tag: ["@UC-08", "@P-04", "@P-05"] },
    async ({ page }) => {
      await page.setViewportSize({ width, height });
      await at(page, "2026-12-18T08:55");
      await openWithTestData(page);
      await login(page, "E009");
      await page
        .getByRole("button", { name: "出勤", exact: true })
        .press("Enter");
      const heading = page.getByRole("heading", { name: "今日の打刻" });
      await expect(heading).toBeFocused();
      await expect
        .poll(async () => {
          const box = await heading.boundingBox();
          const tabs = await page.locator(".tab-groups").boundingBox();
          return (
            box !== null &&
            tabs !== null &&
            box.y >= 0 &&
            box.y + box.height <= tabs.y
          );
        })
        .toBe(true);
    },
  );

test(
  "AC-K44 スマートフォンで開いてすぐ、今の状態と時刻と、親指の届く大きな打刻のボタンが見え、表は1行ずつ読める",
  { tag: ["@UC-08", "@UC-11", "@P-04", "@P-05"] },
  async ({ page }) => {
    await at(page, "2026-12-18T08:55");
    await openWithTestData(page);
    await login(page, "E004");
    const viewport = page.viewportSize();
    if (viewport === null) throw new Error("画面の大きさが分かりません");

    // 打刻：動かさずに、状態と時刻と大きなボタンが1画面目に入る。押せないボタンは出ない
    await expect(page.getByText("勤務前", { exact: true })).toBeVisible();
    await expect(page.locator(".punch-clock time")).toHaveText("08:55");
    const clockIn = page.getByRole("button", { name: "出勤", exact: true });
    const box = await clockIn.boundingBox();
    expect(box).not.toBeNull();
    if (box === null) return;
    expect(box.height).toBeGreaterThanOrEqual(56);
    expect(box.width).toBeGreaterThanOrEqual(viewport.width * 0.8);
    // 入った時は、画面のいちばん上から見せる。下がったままだと、ボタンが見えても上の帯と知らせが隠れる（D-097）
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
    // 打刻のボタンより上の帯（名前と知らせ、お知らせ）は、画面の高さの40%以下（使いやすさの目標 T-1）。
    // E004 は打刻漏れの知らせがある人で、知らせが出ていても収まることを確かめる。知らせの帯を低くした AC-K85 も、この高さで確かめる
    const bands = await page.evaluate(() =>
      ["header", ".notices", ".tab-groups"]
        .map((selector) => {
          const rect = document
            .querySelector(selector)
            ?.getBoundingClientRect();
          return rect
            ? `${selector}:${Math.round(rect.top)}+${Math.round(rect.height)}`
            : `${selector}:なし`;
        })
        .join(" "),
    );
    const above = await page.evaluate(() =>
      Math.max(
        ...["header", ".notices"].map(
          (selector) =>
            document.querySelector(selector)?.getBoundingClientRect().bottom ??
            0,
        ),
      ),
    );
    expect(
      above,
      `上の帯（上端+高さ）：${bands}、画面の高さ：${viewport.height}`,
    ).toBeLessThanOrEqual(viewport.height * 0.4);
    // 画面の切り替えは下の帯にあり、打刻のボタンに重ならない（AC-K55）
    const tabs = await page.locator(".tab-groups").boundingBox();
    expect(tabs).not.toBeNull();
    if (tabs === null) return;
    expect(tabs.y + tabs.height).toBeGreaterThanOrEqual(viewport.height - 1);
    expect(box.y + box.height, bands).toBeLessThanOrEqual(tabs.y);
    await expect(page.getByRole("button", { name: "退勤" })).toHaveCount(0);

    await clockIn.click();
    await expect(page.getByText("勤務中（08:55から）")).toBeVisible();
    const clockOut = page.getByRole("button", { name: "退勤" });
    await expect(clockOut).toBeInViewport();
    // 押した後も、画面は動かず、次のボタンが同じ所に出る（D-097）
    expect(await clockOut.boundingBox()).toEqual(box);
    // 同じ所が退勤に変わるため、押した直後は押せず、二度押しで退勤が残らない。少し待つと押せる
    await expect(clockOut).toBeDisabled();
    await expect(clockOut).toBeEnabled();
    await expectNoSideScroll(page);

    // 勤務表：1日が1行で、日付は折れない。画面の切り替えは下に留まる（AC-K84、AC-K109）
    await openTab(page, "勤務表");
    const days = page.getByRole("list", { name: /勤務表/ });
    await expect(page.getByRole("table", { name: /勤務表/ })).toHaveCount(0);
    const first = days.getByRole("listitem").first();
    const row = await first.boundingBox();
    expect(row).not.toBeNull();
    if (row === null) return;
    expect(row.height).toBeLessThan(96);
    await expect(first).toContainText("12/1（火）");
    await expect(
      days.getByRole("button", { name: "2026-12-01の申請へ" }),
    ).toBeInViewport();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect(
      page.getByRole("navigation", { name: "画面の切り替え" }),
    ).toBeInViewport();
    await expectNoSideScroll(page);
  },
);

test(
  "AC-K46 スマートフォンの幅で勤務表を開くと、動かさずに今月の合計と日の行が1行見え、確定のボタンは表の後ろにある",
  { tag: ["@UC-10", "@UC-11", "@P-04", "@P-05"] },
  async ({ page }) => {
    await at(page, "2026-12-18T08:55");
    await openWithTestData(page);
    await login(page, "E004");
    // スマートフォンの幅では、日の行が1行入る（使いやすさの目標 T-3）
    await expectTimesheetFirstView(page, 1);
  },
);

test("AC-K37 スマートフォンで、版の切り替えは押す所の高さが44px以上ある（使いやすさの目標 T-8）", async ({
  page,
}) => {
  for (const path of ["./app/", "./"]) {
    await page.goto(path);
    const links = page
      .getByRole("group", { name: "版の切り替え" })
      .getByRole("link");
    await expect(links).toHaveCount(2);
    for (const link of await links.all()) {
      const box = await link.boundingBox();
      expect(box?.height ?? 0, path).toBeGreaterThanOrEqual(44);
    }
  }
});

test("AC-K86 スマートフォンで、上の帯は、製品の名前と版の切り替えだけの1行になる", async ({
  page,
}) => {
  await openWithTestData(page);
  await login(page, "E004");
  const bar = page.locator("header.app-bar");
  for (const width of [390, 360, 320]) {
    await page.setViewportSize({ width, height: 740 });
    const title = (await bar.getByRole("heading", { level: 1 }).boundingBox())!;
    const switcher = (await bar
      .getByRole("group", { name: "版の切り替え" })
      .boundingBox())!;
    // 名前の右に、重ならずに同じ行で並び、右の外に出ない
    expect(switcher.x, `幅${width}`).toBeGreaterThanOrEqual(
      title.x + title.width,
    );
    expect(switcher.x + switcher.width, `幅${width}`).toBeLessThanOrEqual(
      width,
    );
    expect(switcher.y, `幅${width}`).toBeLessThan(title.y + title.height);
    // 帯は3.25rem（52px）と下の線で、2行にならない
    expect((await bar.boundingBox())!.height, `幅${width}`).toBeLessThan(60);
  }
  // 会社の名前、ログインしている人、ログアウトは「その他」の中
  await expect(bar.locator(".signed-in")).toBeHidden();
  const nav = page.getByRole("navigation", { name: "画面の切り替え" });
  await nav.getByRole("button", { name: "その他" }).click();
  await expect(nav.getByText("田中 翔太（従業員）")).toBeVisible();
  await expect(nav.getByText("サンプル商事株式会社")).toBeVisible();
  await nav.getByRole("button", { name: "ログアウト" }).click();
  await expect(
    page.getByRole("heading", { name: "ログイン", exact: true }),
  ).toBeVisible();
});

// E004 は一覧が短く、開くと「その他」のあった所のすぐ上に「ログアウト」が来る
for (const id of ["E004", "E003", "E001"]) {
  test(`AC-K55 スマートフォンで「その他」と同じ所を続けて押しても、下の画面へ移らず、ログアウトもしない（${id}）`, async ({
    page,
  }) => {
    await openWithTestData(page);
    await login(page, id);
    const nav = page.getByRole("navigation", { name: "画面の切り替え" });
    for (const [width, height] of [
      [390, 844],
      [390, 664],
      [320, 568],
      [740, 360],
    ] as const) {
      await page.setViewportSize({ width, height });
      const box = (await nav
        .getByRole("button", { name: "その他" })
        .boundingBox())!;
      for (const [dx, dy] of [
        [0.5, 0.5],
        [0.1, 0.1],
        [0.9, 0.9],
      ] as const) {
        const x = box.x + box.width * dx;
        const y = box.y + box.height * dy;
        await page.mouse.click(x, y);
        await expect(nav).toHaveClass(/more-open/);
        await page.mouse.click(x, y);
        // 開いて閉じただけで、打刻の画面のまま
        await expect(nav).not.toHaveClass(/more-open/);
        await expect(nav.getByRole("button", { name: "打刻" })).toHaveAttribute(
          "aria-pressed",
          "true",
        );
      }
    }
  });
}

test("AC-K55 下の帯の名前は14px以上で、幅320pxでも切れない", async ({
  page,
}) => {
  await openWithTestData(page);
  await page.setViewportSize({ width: 320, height: 640 });
  for (const id of ["E003", "E004"]) {
    if (id === "E003") await login(page, id);
    else await switchUser(page, id);
    const names = await page
      .locator("nav.tab-groups .tab-label:visible")
      .evaluateAll((labels) =>
        labels.map((label) => ({
          name: label.textContent,
          small: parseFloat(getComputedStyle(label).fontSize) < 14,
          cut: label.scrollWidth > label.clientWidth,
        })),
      );
    expect(names).toHaveLength(5);
    expect(names.filter(({ small, cut }) => small || cut)).toEqual([]);
  }
});

test("X-24 役割の多い人でも、ログアウトは名前の隣に1行で出る", async ({
  page,
}) => {
  await openWithTestData(page);
  // 試しのデータで役割がいちばん多い人（従業員、システム管理者、経営者）
  await login(page, "E001");
  await page.getByRole("button", { name: "その他" }).click();
  const account = page.locator(".more-account");
  const logout = account.getByRole("button", { name: "ログアウト" });
  const lines = await logout.evaluate((button) => {
    const range = document.createRange();
    range.selectNodeContents(button);
    return new Set([...range.getClientRects()].map((r) => Math.round(r.top)))
      .size;
  });
  expect(lines).toBe(1);
  await logout.scrollIntoViewIfNeeded();
  const name = await account.locator(".signed-in-name").boundingBox();
  const box = await logout.boundingBox();
  expect(name).not.toBeNull();
  expect(box).not.toBeNull();
  if (name === null || box === null) return;
  // 名前の行の右に並ぶ（名前の上の端からボタンの上の端までが、名前の高さより小さい）
  expect(Math.abs(box.y - name.y)).toBeLessThan(name.height);
  expect(box.x).toBeGreaterThan(name.x);
  await logScreenshot(page, "header-roles-phone", "jpeg");
});

test(
  "AC-K90 AC-B43 スマートフォンの幅でシフトの表を開くと、日付の欄は年を隠して曜日を出し、勤務パターンの欄が横に動かさずに見える",
  { tag: ["@UC-12", "@P-03", "@P-05"] },
  async ({ page }) => {
    await at(page, "2026-12-01T09:00");
    await openWithTestData(page);
    await login(page, "E008");
    await openTab(page, "シフト");
    await page.getByLabel("月", { exact: true }).fill("2026-12");
    const table = page.getByRole("table", { name: /のシフト$/ });
    await expect(
      table.getByRole("cell", { name: /^12-01\s?（火）$/ }),
    ).toBeVisible();
    for (const target of [
      table.getByRole("columnheader", { name: "勤務パターン", exact: true }),
      page.getByLabel("2026-12-01の勤務パターン"),
    ]) {
      const box = await target.boundingBox();
      expect(box).not.toBeNull();
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(
        page.viewportSize()?.width ?? 0,
      );
    }
    await expectNoSideScroll(page);
  },
);

test(
  "AC-B44 スマートフォンの幅で全員のシフトの表を開くと、今日の列から見え、氏名は横に動かしても残る。AC-B45 セルを押して選び、保存できる",
  { tag: ["@UC-12", "@P-02"] },
  async ({ page }) => {
    await at(page, "2026-12-15T09:00");
    await openWithTestData(page);
    await login(page, "E002");
    await openTab(page, "シフト");
    const table = page.getByRole("grid", { name: "2026-12の全員の表" });
    const today = await table
      .getByRole("columnheader", { name: "12/15（火）" })
      .boundingBox();
    const name = await table
      .getByRole("rowheader", { name: /^小林 亮/ })
      .boundingBox();
    if (!today || !name) throw new Error("表が見えない");
    // 今日の列が、氏名の列の右で、画面の中にある
    expect(today.x).toBeGreaterThanOrEqual(name.x + name.width - 1);
    expect(today.x + today.width).toBeLessThanOrEqual(
      page.viewportSize()?.width ?? 0,
    );
    expect(name.x).toBeGreaterThanOrEqual(0);
    await expectNoSideScroll(page);

    // 押すと、選ぶ欄が画面の下から開き、押したセルと、保存のボタンは隠れない（AC-B45）
    const cell = table
      .getByRole("row", { name: /^小林 亮/ })
      .getByRole("gridcell")
      .nth(15);
    const size = await cell.boundingBox();
    expect(size?.width).toBeGreaterThanOrEqual(44);
    expect(size?.height).toBeGreaterThanOrEqual(44);
    await cell.click();
    const picker = page.getByRole("dialog", { name: /12\/16/ });
    await expect(picker).toBeInViewport({ ratio: 0.99 });
    const pressed = await cell.boundingBox();
    const sheet = await picker.boundingBox();
    expect((pressed?.y ?? 0) + (pressed?.height ?? 0)).toBeLessThanOrEqual(
      (sheet?.y ?? 0) + 1,
    );
    await picker.getByRole("button", { name: /早番/ }).click();
    const save = page.getByRole("button", { name: "シフトを保存する" });
    const bar = await page.locator(".tab-groups").boundingBox();
    const box = await save.boundingBox();
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(bar?.y ?? 0);
    await save.click();
    await expect(
      page.getByText(/小林 亮さんの2026-12のシフトを保存/),
    ).toBeAttached();
  },
);

test(
  "AC-K88 スマートフォンの幅で会社のルールを開くと、所定休日の曜日のチェックは1つずつ縦に並ばず、横に並ぶ",
  { tag: ["@UC-03", "@P-02"] },
  async ({ page }) => {
    await at(page, "2026-12-01T09:00");
    await openWithTestData(page);
    await login(page, "E001");
    await openTab(page, "会社のルール");
    const choices = page
      .getByRole("group", { name: "所定休日の曜日" })
      .locator("label");
    const tops = await choices.evaluateAll((labels) =>
      labels.map((label) => Math.round(label.getBoundingClientRect().top)),
    );
    expect(tops.length).toBeGreaterThan(1);
    // 同じ行に並ぶチェックがあり、行の数はチェックの数より少ない
    expect(new Set(tops).size, tops.join(" ")).toBeLessThan(tops.length);
    await expectNoSideScroll(page);
  },
);

for (const { width, height } of [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
])
  test(
    `AC-K89 スマートフォンの下の帯で、承認のタブの件数の丸はタブの中に収まり、名前と一緒に切れずに見える：幅${width}`,
    { tag: ["@UC-06", "@P-03"] },
    async ({ page }) => {
      await page.setViewportSize({ width, height });
      await at(page, "2026-12-28T10:00");
      await openWithTestData(page);
      await login(page, "E003");
      const tab = page
        .getByRole("navigation", { name: "画面の切り替え" })
        .getByRole("button", { name: /^承認（\d+件）$/ });
      await expect(tab).toBeVisible();
      const look = await tab.evaluate((button) => {
        const badge = button.querySelector<HTMLElement>(".tab-count")!;
        // 月末は2桁になる
        badge.dataset.count = "99";
        const label = button.querySelector(".tab-label")!;
        const outer = button.getBoundingClientRect();
        const box = badge.getBoundingClientRect();
        return {
          isInside:
            box.width > 0 &&
            box.left >= outer.left &&
            box.right <= outer.right &&
            box.top >= outer.top,
          // 丸が、押せない所に隠れたり、名前に切り取られたりしていない
          isSeen: button.contains(
            document.elementFromPoint(
              box.left + box.width / 2,
              box.top + box.height / 2,
            ),
          ),
          isApart: box.bottom <= label.getBoundingClientRect().top + 1,
          // 帯に出ているほかのタブの名前も切れない
          cut: [
            ...document.querySelectorAll<HTMLElement>(
              "nav.tab-groups .tab-label",
            ),
          ]
            .filter((name) => name.scrollWidth > name.clientWidth)
            .map((name) => name.textContent),
        };
      });
      expect(look).toEqual({
        isInside: true,
        isSeen: true,
        isApart: true,
        cut: [],
      });
    },
  );

test(
  "AC-K91 スマートフォンの幅で、状況の一覧の人の名前は44ピクセル以上の高さで並び、隣の人と押し違えない",
  { tag: ["@UC-07", "@P-03"] },
  async ({ page }) => {
    await at(page, "2026-12-18T18:30");
    await openWithTestData(page);
    await login(page, "E003");
    await openTab(page, "状況");
    const expectTall = async (names: Locator) => {
      await expect(names.first()).toBeVisible();
      const heights = await names.evaluateAll((buttons) =>
        buttons.map((button) => button.getBoundingClientRect().height),
      );
      expect(heights.length).toBeGreaterThan(1);
      expect(Math.min(...heights), heights.join(" ")).toBeGreaterThanOrEqual(
        44,
      );
      await expectNoSideScroll(page);
    };
    await expectTall(
      page.getByRole("list", { name: /の出勤の状況$/ }).getByRole("button"),
    );
    await page.getByRole("button", { name: "締め", exact: true }).click();
    await expectTall(
      page
        .getByRole("table", { name: /の締めの段階$/ })
        .getByRole("listitem")
        .getByRole("button"),
    );
  },
);

/** 隣り合うボタン（帯のように並ぶ画面の切り替えは除く）のうち、くっついているものと、折り返した時に左がそろわないもの。折り返したものの名前も返す */
async function crookedButtons(page: Page) {
  return page.evaluate(() => {
    for (const details of document.querySelectorAll("details")) {
      details.open = true;
    }
    const crooked: string[] = [];
    const wrapped: string[] = [];
    for (const button of document.querySelectorAll(
      "main button + button:not(nav button)",
    )) {
      const box = button.getBoundingClientRect();
      const before = button.previousElementSibling?.getBoundingClientRect();
      if (before === undefined || box.height === 0 || before.height === 0) {
        continue;
      }
      const name = button.getAttribute("aria-label") ?? button.textContent;
      const isWrapped = box.top >= before.bottom - 2;
      if (isWrapped) wrapped.push(name ?? "");
      const gap = isWrapped ? box.top - before.bottom : box.left - before.right;
      const first = button.parentElement
        ?.querySelector(":scope > button")
        ?.getBoundingClientRect();
      const shift = isWrapped ? box.left - (first?.left ?? 0) : 0;
      // 折り返したボタンは行の頭のボタンと左をそろえ、押し間違えないよう8px以上空ける
      if (Math.abs(shift) > 1 || gap < 7.5) {
        crooked.push(
          `「${name}」左のずれ${Math.round(shift)}px 間${Math.round(gap)}px`,
        );
      }
    }
    return { crooked, wrapped };
  });
}

test(
  "AC-K98 スマートフォンの幅で、並んだボタンはくっつかず、折り返しても左がそろう（D-087）",
  { tag: ["@UC-06", "@UC-10", "@P-03", "@P-04"] },
  async ({ page }) => {
    await openWithTestData(page);
    // 国内で使われる小さめの幅にし、ボタンの折り返しが起きやすくする
    await page.setViewportSize({ width: 360, height: 800 });
    const nav = page.getByRole("navigation", { name: "画面の切り替え" });
    const wrapped: string[] = [];
    const crooked: string[] = [];
    const measure = async (place: string) => {
      const found = await crookedButtons(page);
      wrapped.push(...found.wrapped);
      crooked.push(...found.crooked.map((text) => `${place}${text}`));
    };
    await login(page, "E003");
    for (const id of ["E003", "E002", "E001"]) {
      if (id !== "E003") await switchUser(page, id);
      const tabs = (await buttonNames(nav.getByRole("button")))
        .map((name) => name.replace(/（\d+件）$/, ""))
        .filter((name) => !name.startsWith("その他"));
      expect(tabs.length).toBeGreaterThan(3);
      for (const tab of tabs) {
        await openTab(page, tab);
        await eachView(page, tab, (view) => measure(`${id} ${view}`));
      }
    }
    // 押した後に出る確かめの欄も測る。進めるボタンとやめるボタンが並ぶ
    await openTab(page, "データ管理");
    await page
      .getByRole("button", { name: "試しのデータで置き換える" })
      .click();
    await expect(page.getByRole("button", { name: "やめる" })).toBeVisible();
    await measure("データの置き換えの確かめ");
    await openTab(page, "勤務表");
    await page
      .getByRole("button", { name: "この月の勤務表を確定する" })
      .click();
    await expect(page.getByRole("button", { name: "やめる" })).toBeVisible();
    await measure("月の確定の確かめ");
    // 折り返しが1つも無いと確かめにならないので、折り返す所を測っていることも見る。もとの不具合の所（月の確定）は、1行に収まるようになった（AC-G33）
    expect(wrapped).toContain("やめる");
    expect(crooked).toEqual([]);
  },
);

for (const [width, height] of [
  [360, 740],
  [1280, 700],
] as const)
  test(
    `AC-D35 幅${width}で、どの申請を承認しても、済んだことがカードのあった所に見え、次に並ぶ人の氏名を隠さない`,
    { tag: ["@UC-06", "@P-03"] },
    async ({ page }) => {
      await openWithTestData(page);
      await page.setViewportSize({ width, height });
      await login(page, "E004");
      await openTab(page, "申請");
      for (const day of ["14", "15", "16", "17", "18"]) {
        await page.getByLabel("対象の日").first().fill(`2026-12-${day}`);
        await page.getByLabel("時間", { exact: true }).fill("1");
        await page.getByLabel("理由", { exact: true }).fill("締めの準備");
        await page
          .getByRole("button", { name: "申請する", exact: true })
          .click();
        await expect(page.getByRole("status")).toHaveText("申請しました。");
      }
      await switchUser(page, "E003");
      await openTab(page, "承認");
      const cards = page
        .getByRole("list", { name: "承認待ちの申請" })
        .getByRole("listitem");
      const count = await cards.count();
      expect(count).toBeGreaterThanOrEqual(5);
      const done = page.locator(".decided-place");
      // いちばん下、まん中、いちばん上の順に承認する
      for (const index of [count - 1, 2, 0]) {
        const card = cards.nth(index);
        const day = /2026-12-\d\d/.exec((await card.textContent())!)![0];
        await card.getByRole("button", { name: "承認する" }).click();
        const confirm = card.getByRole("button", { name: "承認を確定する" });
        const pressed = (await confirm.boundingBox())!;
        await confirm.click();
        await expect(done).toContainText(day);
        await expect(done).toContainText("承認しました。");
        await expect(done).toBeInViewport({ ratio: 1 });
        // 上の知らせの欄は読み上げのためだけに残し、目に見える文は1か所にする
        expect(
          (await page.getByRole("status").first().locator("..").boundingBox())!
            .width,
        ).toBeLessThanOrEqual(1);
        const place = (await done.boundingBox())!;
        // 押した所から、画面の高さの半分より遠くへ飛ばない
        expect(Math.abs(place.y - pressed.y)).toBeLessThan(height / 2);
        // 次のカードは、文の下から始まる
        if (index < (await cards.count())) {
          const next = (await cards.nth(index).boundingBox())!;
          expect(next.y).toBeGreaterThanOrEqual(place.y + place.height);
        }
        // 横にはみ出さない
        expect(
          await page.evaluate(
            () =>
              document.documentElement.scrollWidth -
              document.documentElement.clientWidth,
          ),
        ).toBe(0);
      }
    },
  );

test(
  "AC-G26 スマートフォンの幅で、2件目の月の確定を差し戻しても済んだことが見え、伝えることは行を分けたまま横にはみ出さずに出る",
  { tag: ["@UC-06", "@UC-10", "@P-03", "@P-04"] },
  async ({ page }) => {
    await openWithTestData(page);
    await page.setViewportSize({ width: 360, height: 800 });
    await login(page, "E004");
    await openTab(page, "勤務表");
    await page
      .getByRole("button", { name: "この月の勤務表を確定する" })
      .click();
    await page.getByRole("button", { name: confirmMonthProceed }).click();

    await switchUser(page, "E003");
    await openTab(page, "承認");
    const cards = page
      .getByRole("list", { name: "承認待ちの月の確定" })
      .getByRole("listitem");
    // 先に待っている月の確定があり、差し戻すのは2件目になる
    await expect(cards).toHaveCount(2);
    const card = cards.nth(1);
    await expect(card).toContainText("田中 翔太");
    await card.getByRole("button", { name: "月の確定を差し戻す" }).click();
    const lines = ["10日：退勤を直してください", "a".repeat(100)];
    await card.getByLabel("本人に伝えること（任意）").fill(lines.join("\n"));
    await card.getByRole("button", { name: "差し戻しを確定する" }).click();
    await expect(cards).toHaveCount(1);
    const done = page.getByText(
      /^田中 翔太さんの2026-12分の確定を差し戻しました/,
    );
    await expect(done).toBeInViewport({ ratio: 1 });
    // 残ったカードの氏名が、文に隠れずに、文の下に見える。別の人の承認のボタンと取り違えないようにする
    const name = cards.first().getByText("伊藤 大輔", { exact: true });
    await expect(name).toBeInViewport({ ratio: 1 });
    const doneBox = (await done.boundingBox())!;
    const nameBox = (await name.boundingBox())!;
    expect(nameBox.y).toBeGreaterThanOrEqual(doneBox.y + doneBox.height);

    await switchUser(page, "E004");
    await openTab(page, "勤務表");
    const comment = page
      .getByRole("note", { name: "差し戻し" })
      .getByText(lines[0]!);
    // innerText は、画面で行が分かれている時だけ改行を返す
    expect((await comment.innerText()).split("\n")).toEqual(lines);
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
  },
);

test(
  "AC-K102 スマートフォンの幅で月を確定しても、合計の枠の文字が枠からはみ出さず、画面が横に動かない（D-090）",
  { tag: ["@UC-10", "@P-04"] },
  async ({ page }) => {
    await openWithTestData(page);
    await page.setViewportSize({ width: 360, height: 740 });
    await login(page, "E004");
    await openTab(page, "勤務表");
    await page
      .getByRole("button", { name: "この月の勤務表を確定する" })
      .click();
    await page.getByRole("button", { name: confirmMonthProceed }).click();
    const totals = page.getByLabel("2026-12の合計");
    await expect(totals).toContainText("本人が確定");
    for (const width of [360, 390, 412]) {
      await page.setViewportSize({ width, height: 740 });
      const spills = await totals.evaluate((list) => {
        // 月の終わりの長い時間でも収まるかを見る。試しのデータの今月は、まだ途中で短い
        list.querySelector("dd")!.textContent = "188:30";
        const root = document.documentElement;
        return [
          ...[...list.querySelectorAll("dd")].map((dd) => {
            const text = document.createRange();
            text.selectNodeContents(dd);
            return {
              name: dd.textContent,
              over:
                text.getBoundingClientRect().right -
                dd.parentElement!.getBoundingClientRect().right,
            };
          }),
          { name: "画面", over: root.scrollWidth - root.clientWidth },
        ].filter(({ over }) => over > 0);
      });
      expect(spills, `幅${width}`).toEqual([]);
    }
  },
);

// 法令の知らせが出る人事・労務。12月は36協定の予告、1月は年5日を取れていない知らせ（上限超過と同じ扱い）
for (const day of ["2026-12-18", "2027-01-20"])
  test(`AC-K44 法令の知らせが出ている人事・労務でも、打刻のボタンが1画面目に全部見える：${day}（D-097）`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 393, height: 659 });
    await at(page, `${day}T08:55`);
    await openWithTestData(page);
    await login(page, "E002");
    await expect(page.getByRole("region", { name: "お知らせ" })).toBeVisible();
    const button = (await page
      .getByRole("button", { name: "出勤", exact: true })
      .boundingBox())!;
    const bar = (await page.locator(".tab-groups").boundingBox())!;
    expect(button.y + button.height).toBeLessThanOrEqual(bar.y);
  });

test("AC-K107 スマートフォンで、上の帯のお知らせを開くと画面いっぱいに出て、閉じると元の画面に戻る", async ({
  page,
}) => {
  await at(page, "2026-12-28T10:00");
  await openWithTestData(page);
  await login(page, "E002");
  await openTab(page, "申請");
  // ほかの画面では、帯を出さずに件数だけで知らせる
  await expect(page.getByRole("region", { name: "お知らせ" })).toHaveCount(0);
  const button = page.getByRole("button", { name: /^お知らせ \d+件$/ });
  for (const [width, height] of [
    [390, 844],
    [320, 568],
    [740, 360],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expectNoSideScroll(page);
    // 上の帯は1行のまま
    const [bar, box] = await Promise.all([
      page.locator(".app-bar").boundingBox(),
      button.boundingBox(),
    ]);
    expect(bar!.height).toBeLessThanOrEqual(56);
    expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    expect(Math.min(box!.width, box!.height)).toBeGreaterThanOrEqual(44);
    await button.click();
    const panel = page.getByRole("dialog", { name: "お知らせ" });
    expect(await panel.boundingBox()).toEqual({ x: 0, y: 0, width, height });
    // いちばん下まで動かしても、閉じられる
    await panel.getByRole("listitem").last().scrollIntoViewIfNeeded();
    await panel.getByRole("button", { name: "閉じる" }).click();
    await expect(panel).toHaveCount(0);
    await expect(button).toBeFocused();
  }
});

test(
  "AC-K55 スマートフォンで「その他」を開くと、画面が多い人でも、一覧は1列に並び、右の外にはみ出さず、下に続きがある間は印が出る（D-096）",
  { tag: ["@P-04", "@P-08"] },
  async ({ page }) => {
    await openWithTestData(page);
    const nav = page.getByRole("navigation", { name: "画面の切り替え" });
    for (const id of ["E001", "E002"]) {
      if (id === "E001") await login(page, id);
      else await switchUser(page, id);
      // 低い画面は、ブラウザの帯が出ている時の高さ。740×360は、横向き
      for (const [width, height] of [
        [390, 844],
        [390, 664],
        [320, 640],
        [740, 360],
      ] as const) {
        await page.setViewportSize({ width, height });
        await nav.getByRole("button", { name: "その他" }).click();
        const list = await nav.evaluate((element) => ({
          over: element.scrollWidth - element.clientWidth,
          outside: [...element.querySelectorAll("button")]
            .filter(
              (button) =>
                button.getBoundingClientRect().right > window.innerWidth,
            )
            .map((button) => button.textContent),
        }));
        expect(list, `${width}×${height} ${id}`).toEqual({
          over: 0,
          outside: [],
        });
        // 行の切れ目で終わる高さ（390×844の E001 など）でも、続きがあると分かる
        await expect(nav).toHaveAttribute("data-more-below", "true");
        await nav.evaluate((element) => {
          element.scrollTop = element.scrollHeight;
        });
        await expect(nav).not.toHaveAttribute("data-more-below");
        await expect(
          nav.getByRole("button", { name: "ログアウト" }),
        ).toBeInViewport({ ratio: 1 });
        // いちばん下の画面まで、一覧の中を縦に動かして開ける
        const last = nav.getByRole("button", { name: "勤務形態" });
        await last.scrollIntoViewIfNeeded();
        await expect(last).toBeInViewport({ ratio: 1 });
        await last.click();
        await expect(
          page.getByRole("heading", { level: 2, name: /勤務形態/ }),
        ).toBeVisible();
        // 開き直すと、また上から見える
        await nav.getByRole("button", { name: "その他" }).click();
        await expect(nav.getByText("自分の勤務")).toBeInViewport({ ratio: 1 });
        expect(await nav.evaluate((element) => element.scrollTop)).toBe(0);
        await nav.getByRole("button", { name: "打刻" }).click();
      }
    }
  },
);

for (const width of [320, 360, 393])
  test(
    `AC-K109 スマートフォンの幅で勤務表の行を押すと、休憩、法定外、深夜と操作が下に開き、横に動かさずに読める：幅${width}`,
    { tag: ["@UC-10", "@P-04", "@P-03"] },
    async ({ page }) => {
      await page.setViewportSize({ width, height: 740 });
      await at(page, "2026-12-18T09:00");
      await openWithTestData(page);
      await login(page, "E004");
      await openTab(page, "勤務表");
      const days = page.getByRole("list", { name: /勤務表/ });
      // 日をまたいだ日。時刻、印、「申請へ」が重ならず、行からはみ出さない
      const day = days.getByRole("listitem").nth(1);
      const toggle = day.locator(".day-toggle");
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
      await expect(toggle).toHaveAccessibleName(
        /出勤 ?13:00 ?、退勤 ?翌00:00 ?要確認：.*残業の申請なし/,
      );
      await toggle.click();
      await expect(day.getByRole("definition")).toHaveText([
        "出勤日",
        "10:00",
        "1:00",
        "2:00",
        "2:00",
      ]);
      await expectNoSideScroll(page);
      const overflow = await days.evaluate((list) =>
        [...list.querySelectorAll<HTMLElement>(".day-item *")]
          .filter((element) => !element.closest(".sr-only"))
          .filter((element) => {
            const row = element.closest(".day-item")!.getBoundingClientRect();
            const request = element
              .closest(".day-item")!
              .querySelector(":scope > .link-button");
            const right =
              request && element.closest(".day-toggle")
                ? request.getBoundingClientRect().left
                : row.right;
            return element.getBoundingClientRect().right > right + 0.5;
          })
          .map((element) => element.textContent),
      );
      expect(overflow).toEqual([]);
      // もう一度押すと閉じる
      await toggle.click();
      await expect(day.getByRole("definition")).toHaveCount(0);

      // 要確認の日数を押すと最初の要確認の日へ移り、Tab で行、申請へと進む（AC-K108）
      await page
        .getByRole("button", { name: /^要確認\d+日。最初の日へ動く$/ })
        .click();
      await expect(days.getByRole("listitem").first()).toBeFocused();
      await page.keyboard.press("Tab");
      await page.keyboard.press("Tab");
      await expect(
        days.getByRole("button", { name: "2026-12-01の申請へ" }),
      ).toBeFocused();
    },
  );

test(
  "AC-K109 上長がスマートフォンの幅で部下の勤務表を開くと、「欠勤にする」は行を開いてから押せる",
  { tag: ["@UC-10", "@P-03"] },
  async ({ page }) => {
    await at(page, "2026-12-18T09:00");
    await openWithTestData(page);
    await login(page, "E003");
    await openTab(page, "勤務表");
    await page.getByLabel("対象の人").selectOption("E006");
    const day = page
      .getByRole("list", { name: /勤務表/ })
      .getByRole("listitem")
      .first();
    const absent = day.getByRole("button", { name: "2026-12-01を欠勤にする" });
    await expect(absent).toHaveCount(0);
    await day.getByRole("button", { name: /^2026-12-01/ }).click();
    await absent.click();
    await expect(day).toContainText("欠勤");
    await expect(
      day.getByRole("button", { name: "2026-12-01の欠勤を取り消す" }),
    ).toBeVisible();
  },
);
