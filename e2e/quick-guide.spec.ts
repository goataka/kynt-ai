import { expect, test, type Locator, type Page } from "@playwright/test";
import { login, openTab, openWithTestData, switchUser } from "./helpers";

/**
 * 紹介ページの「役割ごとに5分で試す」の手順を、書いてあるとおりに通す
 * 手順を書き換えたら、ここも合わせる。画面が変わって手順が古くなったら、ここが落ちる
 * 手順に添える画像も、ここで撮る（試しのデータ、架空の会社と人）。取り出し方は docs/development.md
 * 時計は、ほかの画像と同じ2026年12月18日に合わせる
 */
const outputDirectory = "test-results/about-images";

/** 画像の上の端を、見せたい見出しや表に合わせて撮る */
async function shootFrom(
  page: Page,
  target: Locator,
  name: string,
  above = 16,
) {
  await target.evaluate((element, margin) => {
    const top = element.getBoundingClientRect().top + window.scrollY;
    window.scrollTo(0, Math.max(0, top - margin));
  }, above);
  await page.screenshot({ path: `${outputDirectory}/${name}.png` });
}

test.describe("紹介ページの、役割ごとに5分で試す手順", () => {
  test.use({ viewport: { width: 880, height: 820 } });

  test("従業員、上長、人事・労務の順に、手順のとおりに動く", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    // 一時的：書き出しが届かない原因を探すため、画面のエラーを出す
    page.on("pageerror", (error) => console.log(`PAGEERROR ${error.message}`));
    page.on("console", (message) =>
      console.log(`CONSOLE ${message.type()} ${message.text()}`),
    );
    await page.clock.setFixedTime(new Date("2026-12-18T10:00:00+09:00"));
    await openWithTestData(page);

    await test.step("従業員（E004）：出勤を打刻し、勤務表を見て、残業を申請する", async () => {
      await login(page, "E004");
      await openTab(page, "打刻");
      await page.getByRole("button", { name: "出勤", exact: true }).click();
      await expect(
        page.getByRole("list", { name: "今日の打刻" }).getByText("出勤"),
      ).toBeVisible();

      await openTab(page, "勤務表");
      await page.getByLabel("月", { exact: true }).fill("2026-12");
      await expect(page.getByRole("heading", { name: "勤務表" })).toBeVisible();

      await openTab(page, "申請");
      await page.getByLabel("申請の種類").selectOption({ label: "残業" });
      await page.getByLabel("時間", { exact: true }).fill("1");
      await page.getByLabel("理由").fill("月末の資料の準備");
      await page.getByRole("button", { name: "申請する" }).click();
      await expect(page.getByRole("status")).toHaveText("申請しました。");
      await expect(
        page.getByRole("list", { name: "自分の申請" }),
      ).toContainText("残業");
      await shootFrom(
        page,
        page.getByRole("heading", { name: "申請", exact: true }),
        "guide-employee",
      );
    });

    await test.step("上長（E003）：打刻修正と月の確定を承認し、状況の一覧を見る", async () => {
      await switchUser(page, "E003");
      await openTab(page, /^承認/);
      const pending = page.getByRole("list", { name: "承認待ちの申請" });
      await expect(pending).toContainText("残業");
      await pending
        .getByRole("listitem")
        .filter({ hasText: "打刻修正" })
        .getByRole("button", { name: "承認する" })
        .click();
      await expect(pending).not.toContainText("打刻修正");

      const closes = page.getByRole("list", { name: "承認待ちの月の確定" });
      await closes
        .getByRole("listitem")
        .filter({ hasText: "2026-11" })
        .getByRole("button", { name: "月の確定を承認する" })
        .click();
      await expect(closes).not.toContainText("2026-11");

      await openTab(page, "状況");
      await page.getByLabel("月", { exact: true }).fill("2026-12");
      const items = page.getByRole("table", {
        name: "2026-12の、あなたが承認する人の気をつけること",
      });
      await expect(items).toBeVisible();
      await expect(
        items.getByRole("row").filter({ hasText: "承認待ちの申請" }),
      ).toContainText("試験 三郎");
      await shootFrom(
        page,
        page.getByRole("heading", { name: "状況の一覧" }),
        "guide-manager",
      );
    });

    await test.step("人事・労務（E002）：36協定の予告を見て、11月を締め、比例付与を確かめる", async () => {
      await switchUser(page, "E002");
      await openTab(page, "状況");
      await page.getByLabel("月", { exact: true }).fill("2026-12");
      await expect(
        page
          .getByRole("table", { name: "2026-12の、全員の気をつけること" })
          .getByRole("row")
          .filter({ hasText: "36協定の予告" }),
      ).toContainText("試験 竹（E011）");

      await openTab(page, "36協定");
      await page.getByLabel("月", { exact: true }).fill("2026-12");
      await expect(
        page
          .getByRole("table", { name: "2026-12の時間外と休日労働" })
          .getByRole("row")
          .filter({ hasText: "E011" }),
      ).toBeVisible();

      await openTab(page, "締めと出力");
      await page.getByLabel("対象月").fill("2026-11");
      await page.getByRole("button", { name: "E005を締める" }).click();
      await expect(
        page.getByRole("button", { name: "E005の締めを解除する" }),
      ).toBeVisible();
      // 一時的：書き出しのリンクが押されたかを出す
      await page.evaluate(() => {
        const original = HTMLAnchorElement.prototype.click;
        HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
          console.log(`ANCHOR ${this.download} ${this.href.slice(0, 40)}`);
          original.call(this);
        };
      });
      const download = page.waitForEvent("download", { timeout: 15_000 });
      await page
        .getByRole("button", { name: "給与向けのCSVを書き出す" })
        .click();
      // 一時的：届かなくても後の手順と画像を確かめるため、名前を後で比べる
      const fileName = await download.then(
        (d) => d.suggestedFilename(),
        (error: Error) => `届かない：${error.message.split("\n")[0]}`,
      );
      expect.soft(fileName).toBe("kynt-ai-payroll-2026-11.csv");
      console.log(
        `ALERTS ${JSON.stringify(await page.getByRole("alert").allTextContents())}`,
      );

      await openTab(page, "勤務形態");
      await page.getByRole("button", { name: "W02を変える" }).click();
      await page.getByLabel("週の所定労働日数").fill("3");
      await page.getByRole("button", { name: "勤務形態を保存する" }).click();
      await expect(page.getByRole("status")).toContainText("W02");

      await openTab(page, /^休暇$/);
      const ledger = page.getByRole("table", { name: "年次有給休暇の管理簿" });
      await expect(
        ledger.getByRole("row").filter({ hasText: "E007" }),
      ).toContainText("5日（比例付与）");
      // 比例付与に変わった試験 桜さんの行が、画像の中ほどに入るようにする
      await shootFrom(
        page,
        ledger.getByRole("row").filter({ hasText: "E007" }).first(),
        "guide-hr",
        300,
      );
    });
  });
});

/** 一時的：CI のログから画像を取り出すために出す。取り出したら消す */
test.afterAll(async () => {
  const { readFileSync, existsSync } = await import("node:fs");
  for (const name of ["guide-employee", "guide-manager", "guide-hr"]) {
    const path = `${outputDirectory}/${name}.png`;
    if (!existsSync(path)) continue;
    const text = readFileSync(path).toString("base64");
    for (let i = 0; i < text.length; i += 8000) {
      console.log(`ABOUTIMG ${name} ${i} ${text.slice(i, i + 8000)}`);
    }
  }
});
