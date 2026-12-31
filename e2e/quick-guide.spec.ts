import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  at,
  login,
  blurFocus,
  japaneseBrowserLaunchOptions,
  logScreenshot,
  openTab,
  openWithTestData,
  switchUser,
  useBoldCapableFont,
} from "./helpers";

/**
 * 紹介ページの「役割ごとに5分で試す」の手順を、書いてあるとおりに通す
 * 手順を書き換えたら、ここも合わせる。画面が変わって手順が古くなったら、ここが落ちる
 * 手順に添える画像も、ここで撮る（試しのデータ、架空の会社と人）。取り出し方は docs/development.md
 * 時計は、ほかの画像と同じ2026年12月18日に合わせる
 */
const outputDirectory = "test-results/about-images";

// 月や日付の欄を、日本語の利用者が見るのと同じ形で撮る
test.use({ launchOptions: japaneseBrowserLaunchOptions });

/** 画像の上の端を、見せたい見出しや表に合わせて撮る */
async function shootFrom(
  page: Page,
  target: Locator,
  name: string,
  above = 16,
) {
  await useBoldCapableFont(page);
  await target.evaluate((element, margin) => {
    const top = element.getBoundingClientRect().top + window.scrollY;
    window.scrollTo(0, Math.max(0, top - margin));
  }, above);
  await blurFocus(page);
  await page.screenshot({ path: `${outputDirectory}/${name}.png` });
  // 成果物を取り出せない所でも画像を戻せるよう、ログにも出す（scripts/extract-visual-images.mjs）
  // この試験は Firefox と Safari でも動く。紹介ページの画像はパソコンの Chrome の分だけをログに出す
  if (test.info().project.name === "パソコン") {
    await logScreenshot(page, `about-${name}`, "png");
  }
}

/**
 * 紹介ページの手順に書いてある人の名前を読む。操作はこの名前の人で進めるので、
 * 試しのデータの名前を変えて手順が古いままになると、ここが落ちる（D-115）
 */
async function namesInGuide(page: Page) {
  await page.goto("./");
  const text = (await page.locator("article.guide .steps").allInnerTexts())
    .join("")
    .replace(/\s+/g, "");
  const nameBy = (before: string, after: string) => {
    const name = new RegExp(`${before}([^、。「」]+?)さん${after}`).exec(
      text,
    )?.[1];
    expect(name, `手順の「${before}…さん${after}」`).toBeTruthy();
    return new RegExp([...(name ?? "")].join("\\s*"));
  };
  return {
    correction: nameBy("「承認」のタブで、", "の打刻修正"),
    close: nameBy("「月の確定」で、", "の前の月の分"),
    overtime: nameBy("「36協定の予告」に", "が載っています"),
    partTime: nameBy("週3日になった", "の付与が"),
  };
}

test.describe("紹介ページの、役割ごとに5分で試す手順", () => {
  // 960px より狭いと、タブが画面の下に移る。紹介ページのほかの画像と同じパソコンの幅で撮る
  test.use({ viewport: { width: 1024, height: 820 } });

  test(
    "従業員、上長、人事・労務の順に、手順のとおりに動く",
    {
      tag: [
        "@UC-03",
        "@UC-06",
        "@UC-08",
        "@UC-09",
        "@UC-10",
        "@P-02",
        "@P-03",
        "@P-04",
      ],
    },
    async ({ page }) => {
      test.setTimeout(120_000);
      const names = await namesInGuide(page);
      await at(page, "2026-12-18T10:00");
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
        await expect(
          page.getByRole("heading", { name: "勤務表" }),
        ).toBeVisible();

        await openTab(page, "申請");
        await page.getByLabel("申請の種類").selectOption({ label: "残業" });
        await page.getByLabel("時間", { exact: true }).fill("1");
        await page.getByLabel("理由").fill("月末の資料の準備");
        await page
          .getByRole("button", { name: "申請する", exact: true })
          .click();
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
        const correction = pending
          .getByRole("listitem")
          .filter({ hasText: "打刻修正" })
          .filter({ hasText: names.correction });
        await expect(correction, "手順に書いた人の打刻修正").toHaveCount(1);
        await correction.getByRole("button", { name: "承認する" }).click();
        await page.getByRole("button", { name: "承認を確定する" }).click();
        // 済んだことの文はカードのあった所に残るので、承認を待つ申請だけで見る（AC-D35）
        await expect(
          pending.getByRole("listitem").filter({ hasText: "打刻修正" }),
        ).toHaveCount(0);

        const closes = page.getByRole("list", { name: "承認待ちの月の確定" });
        const november = closes
          .getByRole("listitem")
          .filter({ hasText: "2026-11" })
          .filter({ hasText: names.close });
        // 試しのデータの11月には打刻があり、確かめて承認する合計が見える（AC-G25、D-083）
        await expect(november).toContainText(/実労働\s*1\d\d:\d\d/);
        await november
          .getByRole("button", { name: "月の確定を承認する" })
          .click();
        // 11月は期間が終わり、要確認の日も無いので、知らせを出さずに、確かめるだけで承認される（AC-G12、AC-K104）
        await expect(
          page.getByRole("button", { name: "このまま承認する" }),
        ).toHaveCount(0);
        await november
          .getByRole("button", { name: "月の承認を確定する" })
          .click();
        await expect(closes).not.toContainText("2026-11");

        await openTab(page, "状況");
        await page
          .getByRole("button", { name: "気をつけること", exact: true })
          .click();
        await page.getByLabel("月", { exact: true }).fill("2026-12");
        const items = page.getByRole("table", {
          name: /^2026-12の、あなたが承認する人（\d+人）の気をつけること$/,
        });
        await expect(items).toBeVisible();
        await expect(
          items.getByRole("row").filter({ hasText: "承認待ちの申請" }),
        ).toContainText("田中 翔太");
        // 月80時間超は人事・労務にだけ出す（AC-F07 AC-M01 L-41）
        await expect(items).not.toContainText("月80時間超");
        await shootFrom(
          page,
          page.getByRole("heading", { name: "状況の一覧" }),
          "guide-manager",
        );
      });

      await test.step("人事・労務（E002）：36協定の予告を見て、11月を締め、比例付与を確かめる", async () => {
        await switchUser(page, "E002");
        await openTab(page, "状況");
        await page
          .getByRole("button", { name: "気をつけること", exact: true })
          .click();
        await page.getByLabel("月", { exact: true }).fill("2026-12");
        await expect(
          page
            .getByRole("table", {
              name: /^2026-12の、全員（\d+人）の気をつけること$/,
            })
            .getByRole("row")
            .filter({ hasText: "36協定の予告" }),
        ).toContainText(names.overtime);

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
        // 11月は期間が終わり、要確認の日も無いので、知らせを出さずに、確かめるだけで締まる。手順に知らせの操作は書かない（AC-G12、AC-G27）
        await expect(
          page.getByRole("button", { name: "このまま締める" }),
        ).toHaveCount(0);
        await page.getByRole("button", { name: "月の締めを確定する" }).click();
        await expect(
          page.getByRole("button", { name: "E005の締めを解除する" }),
        ).toBeVisible();
        await page.getByLabel("対象月").fill("2026-12");
        const download = page.waitForEvent("download");
        await page
          .getByRole("button", { name: "給与向けのCSVを書き出す" })
          .click();
        // 12月はまだ締めていない人がいるため、警告を確かめてから書き出し、ファイル名に「未確定」が付く
        await page
          .getByRole("button", { name: "未確定のまま書き出す" })
          .click();
        expect((await download).suggestedFilename()).toBe(
          "kynt-ai-payroll-2026-12-未確定.csv",
        );

        await openTab(page, "勤務形態");
        await page.getByRole("button", { name: "W02を変える" }).click();
        await page.getByLabel("週の所定労働日数").fill("3");
        await page.getByRole("button", { name: "勤務形態を保存する" }).click();
        await expect(page.getByRole("status")).toContainText("W02");

        await openTab(page, /^休暇$/);
        const ledger = page.getByRole("table", {
          name: "年次有給休暇の管理簿",
        });
        await expect(
          ledger.getByRole("row").filter({ hasText: names.partTime }),
        ).toContainText("5日（比例付与）");
        // 比例付与に変わった山本 さくらさんの行が、画像の中ほどに入るようにする
        await shootFrom(
          page,
          ledger.getByRole("row").filter({ hasText: "E007" }).first(),
          "guide-hr",
          300,
        );
      });
    },
  );
});
