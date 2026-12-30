import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  at,
  buttonNames,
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
    // 同じ所が退勤に変わるため、押した直後は押せず、二度押しで退勤が残らない。少し待つと押せる
    await expect(clockOut).toBeDisabled();
    await expect(clockOut).toBeEnabled();
    await expectNoSideScroll(page);

    // 勤務表：日付の欄が1字ずつ縦に折れない。画面の切り替えは下に留まる
    await openTab(page, "勤務表");
    const table = page.getByRole("table", { name: /勤務表/ });
    // 要確認の日は、日付と印の下の2行目に「申請へ」などのボタンが入る。年は隠す（AC-K73、AC-K84）
    const firstDate = table.getByRole("cell", {
      name: /^(2026-)?12-01( 要確認)?( 2026-12-01の申請へ)?( 2026-12-01を欠勤にする)?$/,
    });
    const cell = await firstDate.boundingBox();
    expect(cell).not.toBeNull();
    if (cell === null) return;
    expect(cell.height).toBeLessThan(96);
    // 日付の列が狭く、出勤と退勤の列が横に動かさずに見える（AC-K84）
    for (const name of ["出勤", "退勤"]) {
      const header = await table
        .getByRole("columnheader", { name, exact: true })
        .boundingBox();
      expect(header, name).not.toBeNull();
      expect((header?.x ?? 0) + (header?.width ?? 0), name).toBeLessThanOrEqual(
        page.viewportSize()?.width ?? 0,
      );
    }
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

test("AC-K86 スマートフォンで、上の帯は、製品と会社の名前の横に版の切り替えを置き、名前とログアウトの行と合わせて2行になる", async ({
  page,
}) => {
  await openWithTestData(page);
  await login(page, "E004");
  const title = await page.locator(".app-bar-title").boundingBox();
  const switcher = await page
    .locator("header.app-bar")
    .getByRole("group", { name: "版の切り替え" })
    .boundingBox();
  const name = await page.locator(".signed-in-name").boundingBox();
  expect(title).not.toBeNull();
  expect(switcher).not.toBeNull();
  expect(name).not.toBeNull();
  if (title === null || switcher === null || name === null) return;
  // 切り替えは名前の右で、名前と同じ行にある
  expect(switcher.x).toBeGreaterThan(title.x);
  expect(switcher.y).toBeLessThan(title.y + title.height);
  // ログインしている人の行は、その下の1行
  expect(name.y).toBeGreaterThanOrEqual(
    Math.max(title.y + title.height, switcher.y + switcher.height) - 1,
  );
});

test("X-24 役割の多い人でも、ログアウトは名前の隣に1行で出る", async ({
  page,
}) => {
  await openWithTestData(page);
  // 試しのデータで役割がいちばん多い人（従業員、システム管理者、経営者）
  await login(page, "E001");
  const logout = page.getByRole("button", { name: "ログアウト" });
  const lines = await logout.evaluate((button) => {
    const range = document.createRange();
    range.selectNodeContents(button);
    return new Set([...range.getClientRects()].map((r) => Math.round(r.top)))
      .size;
  });
  expect(lines).toBe(1);
  const name = await page.locator(".signed-in-name").boundingBox();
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

test(
  "AC-K89 スマートフォンの下の帯で、承認のタブの件数の丸はタブの中に収まり、切れずに見える",
  { tag: ["@UC-09", "@P-03"] },
  async ({ page }) => {
    await at(page, "2026-12-28T10:00");
    await openWithTestData(page);
    await login(page, "E003");
    const tab = page
      .getByRole("navigation", { name: "画面の切り替え" })
      .getByRole("button", { name: /^承認（\d+件）$/ });
    await expect(tab).toBeVisible();
    const tabBox = await tab.boundingBox();
    const badgeBox = await tab.locator(".tab-count").boundingBox();
    expect(tabBox).not.toBeNull();
    expect(badgeBox).not.toBeNull();
    if (tabBox === null || badgeBox === null) return;
    expect(badgeBox.width).toBeGreaterThan(0);
    expect(badgeBox.x).toBeGreaterThanOrEqual(tabBox.x);
    expect(badgeBox.x + badgeBox.width).toBeLessThanOrEqual(
      tabBox.x + tabBox.width,
    );
    expect(badgeBox.x + badgeBox.width).toBeLessThanOrEqual(
      page.viewportSize()?.width ?? 0,
    );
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
    const names = page
      .getByRole("table", { name: /の出勤の状況$/ })
      .getByRole("listitem")
      .getByRole("button");
    const heights = await names.evaluateAll((buttons) =>
      buttons.map((button) => button.getBoundingClientRect().height),
    );
    expect(heights.length).toBeGreaterThan(1);
    expect(Math.min(...heights), heights.join(" ")).toBeGreaterThanOrEqual(44);
    await expectNoSideScroll(page);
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
  "AC-D34 スマートフォンの幅で、一覧の下の方の申請を承認しても、だれのどの申請を承認したかが、消えた所に見える",
  { tag: ["@UC-06", "@P-03"] },
  async ({ page }) => {
    await openWithTestData(page);
    await page.setViewportSize({ width: 360, height: 740 });
    await login(page, "E004");
    await openTab(page, "申請");
    for (const day of ["2026-12-16", "2026-12-17", "2026-12-18"]) {
      await page.getByLabel("対象の日").first().fill(day);
      await page.getByLabel("時間", { exact: true }).fill("1");
      await page.getByLabel("理由", { exact: true }).fill("締めの準備");
      await page.getByRole("button", { name: "申請する", exact: true }).click();
      await expect(page.getByRole("status")).toHaveText("申請しました。");
    }
    await switchUser(page, "E003");
    await openTab(page, "承認");
    const list = page.getByRole("list", { name: "承認待ちの申請" });
    const cards = list.getByRole("listitem");
    await expect(cards).toHaveCount(3);
    // まん中の申請を承認すると、文は、前の申請と次の申請の間に出る
    const middle = cards.nth(1);
    await middle.getByRole("button", { name: "承認する" }).click();
    await middle.getByRole("button", { name: "承認を確定する" }).click();
    await expect(cards).toHaveCount(2);
    const done = list.getByText(/^田中 翔太：2026-12-17 .*承認しました。$/);
    await expect(done).toBeInViewport({ ratio: 1 });
    const next = cards.nth(1).getByText(/^田中 翔太：/);
    const doneBox = (await done.boundingBox())!;
    const nextBox = (await next.boundingBox())!;
    expect(nextBox.y).toBeGreaterThanOrEqual(doneBox.y + doneBox.height);
  },
);

test(
  "AC-K104 承認のボタンを同じ所で続けて何度押しても、別の人の分は承認されず、ほかのカードは動かない",
  { tag: ["@UC-06", "@P-03"] },
  async ({ page }) => {
    await openWithTestData(page);
    await page.setViewportSize({ width: 360, height: 740 });
    // 残業の申請を3件と、別の人の12月の確定を出す。E005 の11月の確定は、試しのデータで待っている
    // 申請した人の月を確定しておくと、申請の承認で未確定に戻る（AC-G20）ので、別の人にする
    await login(page, "E004");
    await openTab(page, "申請");
    for (const day of ["2026-12-16", "2026-12-17", "2026-12-18"]) {
      await page.getByLabel("対象の日").first().fill(day);
      await page.getByLabel("時間", { exact: true }).fill("1");
      await page.getByLabel("理由", { exact: true }).fill("締めの準備");
      await page.getByRole("button", { name: "申請する", exact: true }).click();
      await expect(page.getByRole("status")).toHaveText("申請しました。");
    }
    await switchUser(page, "E007");
    await openTab(page, "勤務表");
    await page
      .getByRole("button", { name: "この月の勤務表を確定する" })
      .click();
    await page.getByRole("button", { name: confirmMonthProceed }).click();

    await switchUser(page, "E003");
    await openTab(page, "承認");
    const requests = page
      .getByRole("list", { name: "承認待ちの申請" })
      .getByRole("listitem");
    const closes = page
      .getByRole("list", { name: "承認待ちの月の確定" })
      .getByRole("listitem");
    await expect(closes).toHaveCount(2);
    // 0.7秒おきに押す。続けて押した時の守りは0.5秒で切れるので、場所を詰めない作りだけで防げることを見る
    const pressAgain = async (button: Locator, waitMs: number) => {
      // 押した所が画面の端だと、送りで動くので、先に真ん中へ寄せる
      await button.evaluate((el) => el.scrollIntoView({ block: "center" }));
      const box = (await button.boundingBox())!;
      const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
      // 済んだ文を見せるための送りとは分けて、ページの中の場所で比べる
      const place = () =>
        closes
          .last()
          .evaluate((el) =>
            Math.round(el.getBoundingClientRect().top + window.scrollY),
          );
      const before = await place();
      for (let count = 0; count < 4; count += 1) {
        await page.mouse.click(x, y);
        await page.waitForTimeout(waitMs);
      }
      // 残っている、いちばん下の人のカードは、押す前と同じ所にある
      expect(await place()).toBe(before);
    };
    // 申請を下から順に。前は、消えた所に月の確定のボタンが来た。残りが1件になっても、絞りの欄は消えない
    for (const [left, waitMs] of [
      [2, 700],
      [1, 250],
      [0, 700],
    ] as const) {
      const last = requests.last();
      await last.getByRole("button", { name: "承認する" }).click();
      await pressAgain(
        last.getByRole("button", { name: "承認を確定する" }),
        waitMs,
      );
      await expect(requests).toHaveCount(left);
      await expect(closes).toHaveCount(2);
    }
    // 月の確定どうし。1人目を承認しても、次の人のカードは動かない
    await pressAgain(
      closes.first().getByRole("button", { name: "月の確定を承認する" }),
      700,
    );
    await expect(closes).toHaveCount(1);
    await expect(closes.first()).toContainText("山本 さくら");
  },
);

test(
  "AC-K104 ほかのカードの欄を開いたままでも、申請が1件だけでも、判断した時に残りのカードは動かない",
  { tag: ["@UC-06", "@P-03"] },
  async ({ page }) => {
    await openWithTestData(page);
    // 月の確定を4件にする。E005 の11月は、試しのデータで待っている
    await login(page, "E004");
    for (const id of ["E004", "E006", "E007"]) {
      if (id !== "E004") await switchUser(page, id);
      await openTab(page, "勤務表");
      await page
        .getByRole("button", { name: "この月の勤務表を確定する" })
        .click();
      await page.getByRole("button", { name: confirmMonthProceed }).click();
    }
    // 申請は1件だけ。月を確定していない人が出す
    await switchUser(page, "E005");
    await openTab(page, "申請");
    await page.getByLabel("理由", { exact: true }).fill("締めの準備");
    await page.getByRole("button", { name: "申請する", exact: true }).click();
    await switchUser(page, "E003");
    await openTab(page, "承認");
    const requests = page
      .getByRole("list", { name: "承認待ちの申請" })
      .getByRole("listitem");
    const closes = page
      .getByRole("list", { name: "承認待ちの月の確定" })
      .getByRole("listitem");
    await expect(requests).toHaveCount(1);
    await expect(closes).toHaveCount(4);
    const place = (card: Locator) =>
      card.evaluate((el) =>
        Math.round(el.getBoundingClientRect().top + window.scrollY),
      );
    const first = closes.first();
    const before = await place(first);
    await requests.first().getByRole("button", { name: "承認する" }).click();
    const opened = await place(first);
    await requests
      .first()
      .getByRole("button", { name: "承認を確定する" })
      .click();
    await expect(requests).toHaveCount(0);
    // 済んだカードは、押した時の高さのまま。初めから無かった絞りの欄は出ない
    expect(await place(first)).toBe(opened);
    expect(opened).toBeGreaterThanOrEqual(before);
    await expect(page.getByLabel("申請の種類")).toHaveCount(0);

    // 1件目の差し戻しの欄を開いて書いたまま、最後から2件目を差し戻す
    await first.getByRole("button", { name: "月の確定を差し戻す" }).click();
    const comment = first.getByLabel("本人に伝えること（任意）");
    await comment.fill("10日を直してください");
    const second = closes.nth(2);
    await second.getByRole("button", { name: "月の確定を差し戻す" }).click();
    const last = closes.last();
    const lastPlace = await place(last);
    await second.getByRole("button", { name: "差し戻しを確定する" }).click();
    await expect(closes).toHaveCount(3);
    expect(await place(last)).toBe(lastPlace);
    await expect(comment).toHaveValue("10日を直してください");
  },
);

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
        await measure(`${id} ${tab}`);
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
    // 折り返しが1つも無いと確かめにならないので、もとの不具合の所が折り返していることも見る
    expect(wrapped).toContain("月の確定を差し戻す");
    expect(crooked).toEqual([]);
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
    const list = page.getByRole("list", { name: "承認待ちの月の確定" });
    const cards = list.getByRole("listitem");
    // 先に待っている月の確定があり、差し戻すのは2件目になる
    await expect(cards).toHaveCount(2);
    const card = cards.nth(1);
    await expect(card).toContainText("田中 翔太");
    await card.getByRole("button", { name: "月の確定を差し戻す" }).click();
    const lines = ["10日：退勤を直してください", "a".repeat(100)];
    await card.getByLabel("本人に伝えること（任意）").fill(lines.join("\n"));
    await card.getByRole("button", { name: "差し戻しを確定する" }).click();
    await expect(cards).toHaveCount(1);
    const done = list.getByText(
      /^田中 翔太さんの2026-12分の確定を差し戻しました/,
    );
    await expect(done).toBeInViewport({ ratio: 1 });
    // 済んだ文は、そのカードのあった所に出る。残ったカードは動かず、重ならない。別の人の承認のボタンと取り違えないようにする
    await expect(cards.first()).toContainText("伊藤 大輔");
    const doneBox = (await done.boundingBox())!;
    const restBox = (await cards.first().boundingBox())!;
    expect(doneBox.y).toBeGreaterThanOrEqual(restBox.y + restBox.height);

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
