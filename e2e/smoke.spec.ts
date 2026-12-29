import { expect, test } from "@playwright/test";
import { login, openTab, openWithTestData, switchUser } from "./helpers";

test.describe("公開した画面の基本の流れ", () => {
  test("AC-K01 AC-K07 AC-K37 初めて開くと、試しのデータか自社の登録かを選べ、実証版の表示は画面の下に1行だけ出て、上で版を切り替えられる", async ({
    page,
  }) => {
    await page.goto("./app/");
    await expect(page).toHaveTitle(/kynt-ai/);
    await expect(
      page.getByRole("button", { name: "試しのデータを読み込む" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "登録して始める" }),
    ).toBeVisible();
    await expect(
      page.getByRole("contentinfo").getByText(/実証版です。/),
    ).toBeVisible();
    await expect(page.getByText(/実証版です。/)).toHaveCount(1);
    const switcher = page
      .locator("header.app-bar")
      .getByRole("group", { name: "版の切り替え" });
    await expect(
      switcher.getByRole("link", { name: "リリース版" }),
    ).toHaveAttribute("aria-current", "page");
    await expect(
      switcher.getByRole("link", { name: "開発版" }),
    ).toHaveAttribute("href", /preview\/app\/$/);
  });

  test(
    "AC-K01 AC-K33 AC-K97 会社と最初のシステム管理者を登録すると、そのままログインし、会社名と次に登録するものが出る",
    { tag: ["@UC-18", "@P-10"] },
    async ({ page }) => {
      await page.goto("./app/");
      await page.getByLabel("会社の名前（必須）").fill("サンプル商事株式会社");
      await page
        .getByLabel("管理者の番号（必須）", { exact: true })
        .fill("A001");
      await page
        .getByLabel("管理者の氏名（必須）", { exact: true })
        .fill("試験 管理者");
      await page.getByLabel(/管理者のパスワード/).fill("e2e-admin-pass");
      await page.getByRole("button", { name: "登録して始める" }).click();
      await expect(
        page.getByRole("heading", { name: "はじめに" }),
      ).toBeHidden();
      await expect(page.getByText("試験 管理者（")).toBeVisible();
      await expect(page.getByText("サンプル商事株式会社")).toBeVisible();
      await page
        .getByRole("region", { name: "はじめの登録" })
        .getByRole("button", { name: "従業員" })
        .click();
      await expect(
        page.getByRole("button", { name: "新しい従業員を登録する" }),
      ).toBeVisible();
    },
  );

  test(
    "AC-J04 違うパスワードでは入れず、どちらが違うかを出さない。続けて正しいパスワードで入ると、前の失敗の知らせは残らない",
    { tag: ["@UC-16", "@P-08"] },
    async ({ page }) => {
      await openWithTestData(page);
      await page.getByLabel("従業員番号", { exact: true }).fill("E010");
      await page
        .getByLabel("パスワード", { exact: true })
        .fill("wrong-password");
      await page.getByRole("button", { name: "ログイン" }).click();
      await expect(page.getByRole("alert")).toHaveText(
        "従業員番号かパスワードが違います。",
      );

      // login は、ログアウトのボタンか知らせのどちらかが出た時に、知らせが無いことを確かめる
      await login(page, "E010");
      await expect(page.getByRole("alert")).toHaveCount(0);
    },
  );

  test("J-03 ログインした状態は、ページを読み直しても保たれ、データも残る", async ({
    page,
  }) => {
    await openWithTestData(page);
    await login(page, "E010");
    await page.getByRole("button", { name: "出勤" }).click();
    await expect(
      page.getByRole("list", { name: "今日の打刻" }).getByText(/出勤/),
    ).toBeVisible();

    await page.reload();
    await expect(
      page.getByRole("button", { name: "ログアウト" }),
    ).toBeVisible();
    await expect(
      page.getByRole("list", { name: "今日の打刻" }).getByText(/出勤/),
    ).toBeVisible();
  });

  test("AC-J06 タブを閉じて開き直すと、ログインし直す必要がある。データは残る", async ({
    page,
    context,
  }) => {
    await openWithTestData(page);
    await login(page, "E010");
    await page.close();

    const reopened = await context.newPage();
    await reopened.goto("./app/");
    await expect(
      reopened.getByRole("heading", { name: "ログイン" }),
    ).toBeVisible();
    await expect(
      reopened.getByRole("button", { name: "ログアウト" }),
    ).toBeHidden();
    // 試しのデータは残っているので、「はじめに」は出ない
    await expect(
      reopened.getByRole("heading", { name: "はじめに" }),
    ).toBeHidden();
    await login(reopened, "E010");
  });

  test(
    "AC-D01 AC-D07 残業を申請し、上長が承認する",
    { tag: ["@UC-06", "@UC-09", "@P-03", "@P-04"] },
    async ({ page }) => {
      await openWithTestData(page);
      await login(page, "E010");
      await openTab(page, "申請");
      await page.getByLabel("理由", { exact: true }).fill("月末の締め");
      await page.getByRole("button", { name: "申請する", exact: true }).click();

      await switchUser(page, "E001");
      await openTab(page, "承認（1件）");
      await page.getByRole("button", { name: "承認する" }).click();
      await page.getByRole("button", { name: "承認を確定する" }).click();
      await expect(
        page.getByText("承認待ちの申請はありません。"),
      ).toBeVisible();
    },
  );

  test(
    "AC-C04 夜勤の人の12月の勤務表が出る",
    { tag: ["@UC-11", "@P-05"] },
    async ({ page }) => {
      await openWithTestData(page);
      await login(page, "E009");
      await openTab(page, "勤務表");
      await page.getByLabel("月", { exact: true }).fill("2026-12");
      await expect(
        page.getByRole("row", { name: /^2026-12-02 / }).first(),
      ).toBeVisible();
      await expect(
        page.getByText("夜勤（22:00から07:00）").first(),
      ).toBeVisible();
    },
  );

  test(
    "AC-G04 人事が給与向けのCSVを書き出せる",
    { tag: ["@UC-03", "@UC-17", "@P-02", "@P-09"] },
    async ({ page }) => {
      await openWithTestData(page);
      await login(page, "E002");
      await openTab(page, "締めと出力");
      await page.getByLabel("対象月", { exact: true }).fill("2026-12");
      const downloading = page.waitForEvent("download");
      await page
        .getByRole("button", { name: "給与向けのCSVを書き出す" })
        .click();
      // 締めていない人がいるので、確かめてから書き出し、ファイル名に未確定が付く（AC-G08）
      await page.getByRole("button", { name: "未確定のまま書き出す" }).click();
      const download = await downloading;
      expect(download.suggestedFilename()).toBe(
        "kynt-ai-payroll-2026-12-未確定.csv",
      );
      const path = await download.path();
      const { readFile } = await import("node:fs/promises");
      const csv = await readFile(path, "utf8");
      expect(csv).toContain("E004");
    },
  );

  test("AC-K02 データをJSONで書き出し、空のブラウザで読み込むと同じ状態に戻る", async ({
    page,
    browser,
  }) => {
    await openWithTestData(page);
    await login(page, "E001");
    await openTab(page, "データ管理");
    const downloading = page.waitForEvent("download");
    await page.getByRole("button", { name: "JSONで書き出す" }).click();
    const path = await (await downloading).path();

    const other = await browser.newContext();
    const fresh = await other.newPage();
    await fresh.goto("./app/");
    await fresh.getByLabel("会社の名前（必須）").fill("サンプル商事株式会社");
    await fresh
      .getByLabel("管理者の番号（必須）", { exact: true })
      .fill("A001");
    await fresh
      .getByLabel("管理者の氏名（必須）", { exact: true })
      .fill("試験 管理者");
    await fresh.getByLabel(/管理者のパスワード/).fill("e2e-admin-pass");
    await fresh.getByRole("button", { name: "登録して始める" }).click();
    await expect(fresh.getByRole("heading", { name: "はじめに" })).toBeHidden();
    await openTab(fresh, "データ管理");
    await fresh.getByLabel(/JSONを読み込む/).setInputFiles(path);
    // 置き換える前の確かめに、画面の中で答える（D-022）
    await fresh.getByRole("button", { name: "読み込んで置き換える" }).click();
    // 読み込んだデータに A001 はいないので、ログインの画面に戻る
    await expect(
      fresh.getByRole("heading", { name: "ログイン" }),
    ).toBeVisible();
    await login(fresh, "E004");
    await expect(fresh.getByText(/田中 翔太（従業員）/)).toBeVisible();
    await other.close();
  });
});
