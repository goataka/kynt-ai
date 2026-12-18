import { expect, test } from "@playwright/test";
import { login, openTab, openWithTestData } from "./helpers";

/**
 * トップ（public/index.html、製品の紹介）の確認
 * 初めての人が、試し方とご利用にあたってを読み、アプリへ移れることを確かめる
 */
test.describe("紹介ページ", () => {
  test(
    "試し方、よくある質問が出て、検索に載せない設定がある。実証版の囲みは出さない",
    { tag: ["@UC-01", "@P-01"] },
    async ({ page }) => {
      await page.goto("./");
      await expect(page).toHaveTitle(
        /AIが運用し、自社に合わせて変える勤怠管理/,
      );
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(page.getByRole("note", { name: "実証版です" })).toHaveCount(
        0,
      );
      await expect(page.getByRole("heading", { name: "試し方" })).toBeVisible();
      await expect(
        page.getByRole("table", { name: /役割ごとの試しのアカウント/ }),
      ).toContainText("E004");
      await expect(
        page.getByRole("heading", { name: "よくある質問" }),
      ).toBeVisible();
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
        "content",
        /noindex/,
      );
    },
  );

  test(
    "AC-K16 ご利用にあたってで、保証がないこと、法令の助言ではないこと、データの扱いが読める",
    { tag: ["@UC-01", "@P-01"] },
    async ({ page }) => {
      await page.goto("./");
      await page.getByRole("link", { name: "ご利用にあたって" }).click();
      const notice = page.getByRole("region", { name: "ご利用にあたって" });
      await expect(notice).toContainText("保証はありません");
      await expect(notice).toContainText("法令の判断の助言ではありません");
      await expect(notice).toContainText("外へ送りません");
    },
  );

  test("よくある質問を開くと答えが読める", async ({ page }) => {
    await page.goto("./");
    const answer = page.getByText(/LocalStorage/);
    await expect(answer).toBeHidden();
    await page.getByText("入れたデータはどこに保存されますか").click();
    await expect(answer).toBeVisible();
  });

  test("よくある質問で、データの戻し方と不具合や要望の伝え方が分かる", async ({
    page,
  }) => {
    await page.goto("./");
    const faq = page.locator(".faq details");
    await expect(faq).toHaveCount(15);
    await page.getByText("試したデータを最初の状態に戻せますか").click();
    await expect(
      page.locator(".faq").getByText(/「試しのデータで置き換える」を押します/),
    ).toBeVisible();
    await page.getByText("不具合や要望はどこに伝えればよいですか").click();
    await expect(
      page.getByRole("link", { name: "GitHubのリポジトリのDiscussions" }),
    ).toHaveAttribute("href", "https://github.com/goataka/kynt-ai/discussions");
    await page
      .getByText("AIが製品を変える時、誰が確かめ、いつ入り、誤ったら戻せますか")
      .click();
    await expect(
      page.locator("#faq-change").getByText(/前に公開した版に戻し/),
    ).toBeVisible();
    await page
      .getByText("法令への対応は、どこを見れば確かめられますか")
      .click();
    await expect(
      page
        .locator(".faq details[open]")
        .getByRole("link", { name: "法令と機能の対応表" })
        .first(),
    ).toBeVisible();
  });

  test("画面の画像がすべて読み込める", async ({ page }) => {
    await page.goto("./");
    const images = page.locator("main img");
    const count = await images.count();
    for (let i = 0; i < count; i += 1) {
      const image = images.nth(i);
      await image.scrollIntoViewIfNeeded();
      await expect(image).toHaveAttribute("alt", /.+/);
      await expect
        .poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth))
        .toBeGreaterThan(0);
    }
  });

  test("外部のサイトから何も読み込まない", async ({ page, baseURL }) => {
    const origin = new URL(baseURL ?? "").origin;
    const requested: string[] = [];
    page.on("request", (request) => requested.push(request.url()));
    await page.goto("./");
    await page.mouse.wheel(0, 20_000);
    await page.waitForLoadState("networkidle");
    expect(requested.filter((url) => new URL(url).origin !== origin)).toEqual(
      [],
    );
  });

  test("AC-K37 トップの上に、リリース版と開発版の切り替えがあり、今の版に印が付く", async ({
    page,
  }) => {
    await page.goto("./");
    const switcher = page
      .getByRole("banner")
      .getByRole("group", { name: "版の切り替え" });
    await expect(
      switcher.getByRole("link", { name: "リリース版" }),
    ).toHaveAttribute("aria-current", "page");
    const preview = switcher.getByRole("link", { name: "開発版" });
    await expect(preview).toBeVisible();
    await expect(preview).toHaveAttribute("href", "/kynt-ai/preview/");
  });

  test("「使ってみる」からログインして使う画面へ移れる", async ({ page }) => {
    await page.goto("./");
    await page
      .getByRole("main")
      .getByRole("link", { name: "使ってみる" })
      .first()
      .click();
    await expect(
      page.getByRole("button", { name: "試しのデータを読み込む" }),
    ).toBeVisible();
  });
});

/**
 * リリース情報のページ（public/about/releases/）の確認
 * 機能ごとに困りごとと試し方が出て、アプリへ移れることを確かめる
 */
test.describe("リリース情報", () => {
  test("機能ごとに、困りごと、楽になること、試し方が出る", async ({ page }) => {
    await page.goto("./about/releases/");
    await expect(page).toHaveTitle(/リリース情報/);
    await expect(
      page
        .getByRole("navigation", { name: "ページ" })
        .getByRole("group", { name: "版の切り替え" }),
    ).toBeVisible();
    const items = page.locator("[data-feature]");
    expect(await items.count()).toBeGreaterThan(10);
    for (const item of await items.all()) {
      await expect(item).toContainText("困りごと");
      await expect(item).toContainText("こう楽になる");
      await expect(item).toContainText("試すなら");
      await expect(item.getByRole("link")).toHaveCount(1);
    }
    await expect(page.getByRole("heading", { name: /検討中/ })).toBeVisible();
  });

  test("紹介ページから開け、「アプリで試す」からアプリの画面へ移れる", async ({
    page,
  }) => {
    await page.goto("./");
    await page
      .getByRole("navigation", { name: "ページ" })
      .getByRole("link", { name: "リリース情報" })
      .click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "できるようになったこと",
    );
    await page
      .locator('[data-feature="打刻"]')
      .getByRole("link", { name: "アプリで試す" })
      .click();
    await expect(
      page.getByRole("button", { name: "試しのデータを読み込む" }),
    ).toBeVisible();
  });

  test("外部のサイトから何も読み込まない", async ({ page, baseURL }) => {
    const origin = new URL(baseURL ?? "").origin;
    const requested: string[] = [];
    page.on("request", (request) => requested.push(request.url()));
    await page.goto("./about/releases/");
    await page.waitForLoadState("networkidle");
    expect(requested.filter((url) => new URL(url).origin !== origin)).toEqual(
      [],
    );
  });
});

test("ログインの前の画面から、紹介ページとリリース情報へ移れる", async ({
  page,
}) => {
  await page.goto("./app/");
  await expect(
    page.getByRole("heading", {
      name: "AIが運用し、自社に合わせて変えてくれる勤怠管理です",
    }),
  ).toBeVisible();
  await page
    .getByRole("link", { name: "できるようになったこと（リリース情報）" })
    .click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "できるようになったこと",
  );
  await page.goBack();
  await page.getByRole("link", { name: "kynt-ai のくわしい紹介" }).click();
  await expect(page).toHaveTitle(/AIが運用し、自社に合わせて変える勤怠管理/);
});

test("AC-K39 AC-K42 試しのデータを読み込むと、済んだことが出て、役割を選ぶボタンへ移る。ログアウトの後は、ログインの欄がすぐ使える", async ({
  page,
}) => {
  await openWithTestData(page);
  await expect(page.getByText(/^試しのデータを読み込みました。/)).toBeVisible();
  const first = page.getByRole("button", { name: "従業員として入る" });
  await expect(first).toBeFocused();
  await expect(first).toBeInViewport();
  const idField = page.getByRole("textbox", { name: "従業員番号" });
  await login(page, "E004");
  await page.getByRole("button", { name: "ログアウト" }).click();
  await expect(idField).toBeFocused();
  await expect(idField).toBeInViewport();
});

test("AC-K42 役割を選ぶと、パスワードを入れずにその人で入り、その役割が毎日使う画面が開く", async ({
  page,
}) => {
  await openWithTestData(page);
  await page.getByRole("button", { name: "人事・労務として入る" }).click();
  await expect(page.getByText(/^佐藤 由美（/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "締めと出力", pressed: true }),
  ).toBeVisible();
});

test("AC-K40 ログインの後の「この画面の使い方」から、サイトの中の機能リファレンスの、開いているタブの節が開く", async ({
  page,
}) => {
  await openWithTestData(page);
  await login(page, "E004");
  await openTab(page, "勤務表");
  await page
    .getByRole("link", { name: "この画面の使い方（機能リファレンス）" })
    .click();
  await expect(page).toHaveURL(/\/manual\/feature-reference\/#/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "機能リファレンス",
  );
  await expect(
    page.getByRole("heading", { level: 2, name: "勤務表" }),
  ).toBeInViewport();
  await page
    .getByRole("main")
    .getByRole("link", { name: "運用の手引き" })
    .first()
    .click();
  await expect(page).toHaveURL(/\/manual\/operations-guide\//);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "運用の手引き",
  );
});

test("ログインの前の画面とリリース情報から、役割ごとに5分で試す手順へ移れる", async ({
  page,
}) => {
  await page.goto("./app/");
  await page.getByText("試しのデータで試す").click();
  await expect(page.getByText("全員共通のパスワード")).toBeVisible();
  await page.getByRole("link", { name: "役割ごとに5分で試す" }).click();
  const guide = page.getByRole("heading", { name: "役割ごとに5分で試す" });
  await expect(guide).toBeInViewport();
  for (const role of ["従業員", "上長", "人事・労務"]) {
    await expect(
      page.getByRole("article", { name: new RegExp(`^${role}：`) }),
    ).toBeVisible();
  }

  await page.goto("./about/releases/");
  await page
    .getByRole("navigation", { name: "ページ" })
    .getByRole("link", { name: "5分で試す" })
    .click();
  await expect(guide).toBeInViewport();
});

test("3ページに、共有した時のタイトル、説明、画像がある", async ({
  page,
  request,
}) => {
  for (const path of ["./app/", "./", "./about/releases/"]) {
    await page.goto(path);
    for (const property of ["og:title", "og:description", "og:url"]) {
      await expect(
        page.locator(`meta[property="${property}"]`),
      ).toHaveAttribute("content", /.+/);
    }
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute(
      "content",
      "summary_large_image",
    );
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
      "content",
      "https://goataka.github.io/kynt-ai/about/images/og.png",
    );
  }
  // 公開先の画像と同じものが、ビルドに入っている
  const image = await request.get("./about/images/og.png");
  expect(image.ok()).toBe(true);
  expect(image.headers()["content-type"]).toContain("image/png");
});

test("前の紹介ページのURLは、位置を保ってトップへ移る", async ({ page }) => {
  await page.goto("./about/#faq");
  await expect(page).toHaveURL(/\/kynt-ai\/#faq$|\/#faq$/);
  await expect(page).toHaveTitle(/AIが運用し、自社に合わせて変える勤怠管理/);
  await expect(
    page.getByRole("heading", { name: "よくある質問" }),
  ).toBeInViewport();
});

test("トップの「使ってみる」から、ログインして使う画面（/app/）へ移れる", async ({
  page,
}) => {
  await page.goto("./");
  await page
    .getByRole("navigation", { name: "ページ" })
    .getByRole("link", { name: "使ってみる" })
    .click();
  await expect(page).toHaveURL(/\/app\/$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "kynt-ai 勤怠管理" }),
  ).toBeVisible();
});
