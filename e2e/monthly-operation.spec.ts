import { expect, test, type Page } from "@playwright/test";
import {
  at,
  login,
  openTab,
  openWithTestData,
  punch,
  switchUser,
  passCloseWarning,
  confirmMonthProceed,
} from "./helpers";

/**
 * 基本の運用を、実際の画面で1か月通して確かめる
 * 試しのデータの会社に新しい人が入り、12月に働いて、1月の初めに締めて給与向けのCSVを出すまで
 * 時計を日本時間の決まった日時に合わせ、役割ごとにログインして操作する
 */

const newcomer = { id: "E012", name: "試験 新人" };
const firstPassword = "e2e-first-pass";
const ownPassword = "e2e-own-pass";

/** 9時から18時（休憩は12時から1時間）の打刻。退勤の時刻を変えられ、無しにもできる */
async function workDay(page: Page, date: string, clockOut: string | null) {
  await punch(page, `${date}T09:00`, "出勤");
  await punch(page, `${date}T12:00`, "休憩の開始");
  await punch(page, `${date}T13:00`, "休憩の終了");
  if (clockOut !== null) await punch(page, `${date}T${clockOut}`, "退勤");
}

function pendingRequest(page: Page, ...texts: string[]) {
  let item = page
    .getByRole("list", { name: "承認待ちの申請" })
    .getByRole("listitem");
  for (const text of texts) item = item.filter({ hasText: text });
  return item;
}

async function requestCorrection(page: Page, reason: string) {
  await openTab(page, "申請");
  await page.getByLabel("申請の種類").selectOption({ label: "打刻修正" });
  await page.getByLabel("対象の日").fill("2026-12-04");
  await page.getByLabel("打刻の種類").selectOption({ label: "退勤" });
  await page.getByLabel("時刻").fill("18:00");
  await page.getByLabel(/^理由/).fill(reason);
  await page.getByRole("button", { name: "申請する", exact: true }).click();
}

test(
  "AC-K25 基本の運用 登録から打刻、申請と承認、休暇、締め、給与向けのCSVまで1か月を通す",
  {
    tag: [
      "@UC-03",
      "@UC-05",
      "@UC-06",
      "@UC-08",
      "@UC-09",
      "@UC-10",
      "@UC-16",
      "@UC-17",
      "@P-02",
      "@P-03",
      "@P-04",
      "@P-08",
      "@P-09",
    ],
  },
  async ({ page }) => {
    test.setTimeout(180_000);
    await at(page, "2026-12-01T08:30");
    await openWithTestData(page);

    await test.step("システム管理者が新しい人を登録し、パスワードを発行する（AC-H01 AC-J07）", async () => {
      await login(page, "E001");
      await openTab(page, "従業員");
      await page
        .getByRole("button", { name: "新しい従業員を登録する" })
        .click();
      await page.getByLabel("従業員の番号").fill(newcomer.id);
      await page.getByLabel("従業員の氏名").fill(newcomer.name);
      await page.getByLabel("所属").fill("営業部");
      await page.getByLabel("直属の上長").selectOption("E003");
      await page.getByLabel("最初の勤務形態").selectOption("W01");
      await page.getByLabel("入社日").fill("2026-12-01");
      await page.getByRole("button", { name: "保存する" }).click();
      await expect(
        page
          .getByRole("table", { name: "従業員の一覧" })
          .getByRole("row")
          .filter({ hasText: newcomer.name }),
      ).toBeVisible();

      await openTab(page, "パスワード");
      // ラベルの文字に選択肢の文字が混ざるので、見出しのあるフォームから選ぶ
      const resetForm = page
        .locator("form")
        .filter({ hasText: "パスワードの発行と再設定" });
      await resetForm.getByRole("combobox").selectOption(newcomer.id);
      await page.getByLabel("発行するパスワード").fill(firstPassword);
      await page.getByRole("button", { name: "発行する" }).click();
      await expect(page.getByRole("status")).toHaveText(
        `${newcomer.id} のパスワードを発行しました。`,
      );
    });

    await test.step("新しい人が最初のログインで自分のパスワードを決める（AC-J03 AC-J04 AC-K34）", async () => {
      await switchUser(page, newcomer.id, firstPassword);
      const firstPasswordHeading = page.getByRole("heading", {
        name: "自分のパスワードを決める",
      });
      await expect(firstPasswordHeading).toBeVisible();
      await expect(page.getByRole("navigation")).toBeHidden();
      await page.getByLabel("発行されたパスワード").fill(firstPassword);
      await page.getByLabel(/^新しいパスワード/).fill(ownPassword);
      await page.getByRole("button", { name: "パスワードを決める" }).click();
      await expect(firstPasswordHeading).toBeHidden();
      await switchUser(page, newcomer.id, ownPassword);
    });

    await test.step("12月1日から4日まで打刻する。3日は20時まで残業し、4日は退勤を忘れる（AC-C01 AC-C14）", async () => {
      await workDay(page, "2026-12-01", "18:00");
      await workDay(page, "2026-12-02", "18:00");
      await workDay(page, "2026-12-03", "20:00");
      await workDay(page, "2026-12-04", null);
    });

    await test.step("4日の打刻漏れの知らせを見て、残業と打刻修正を申請する（AC-C14 AC-D01 AC-D04）", async () => {
      await at(page, "2026-12-07T09:00");
      await openTab(page, "申請");
      // 4日の出勤から24時間が過ぎたので、どの画面からも、お知らせの件数と中身で打刻漏れが分かる（AC-K107）
      await page.getByRole("button", { name: /^お知らせ \d+件$/ }).click();
      const notices = page.getByRole("dialog", { name: "お知らせ" });
      await expect(
        notices.getByText(/2026-12-04の退勤の打刻がありません（打刻漏れ）/),
      ).toBeVisible();
      await notices.getByRole("button", { name: "閉じる" }).click();
      await page.getByLabel("申請の種類").selectOption({ label: "残業" });
      await page.getByLabel("対象の日").fill("2026-12-03");
      await page.getByLabel("時間", { exact: true }).fill("2");
      await page.getByLabel("分", { exact: true }).fill("0");
      await page.getByLabel(/^理由/).fill("見積もりの締め切り");
      await page.getByRole("button", { name: "申請する", exact: true }).click();

      await requestCorrection(page, "退勤を押し忘れた");
      await expect(
        page
          .getByRole("list", { name: "自分の申請" })
          .getByRole("listitem")
          .filter({ hasText: "承認待ち" }),
      ).toHaveCount(2);
    });

    await test.step("上長が残業を承認し、打刻修正は差し戻す（AC-D01 AC-D06）", async () => {
      await switchUser(page, "E003");
      await openTab(page, /^承認/);
      await pendingRequest(page, newcomer.name, "残業")
        .getByRole("button", { name: "承認する" })
        .click();
      await page.getByRole("button", { name: "承認を確定する" }).click();
      const correction = pendingRequest(page, newcomer.name, "打刻修正");
      await correction.getByRole("button", { name: "差し戻す" }).click();
      await correction
        .getByLabel("本人に伝えること（必須）")
        .fill("退勤した時刻を、入館の記録で確かめてください");
      await correction
        .getByRole("button", { name: "差し戻しを確定する" })
        .click();
      await expect(pendingRequest(page, newcomer.name)).toHaveCount(0);
    });

    await test.step("本人が差し戻しを見て申請し直し、上長が承認すると、直した時刻で計算し、履歴に残る（AC-D05）", async () => {
      await switchUser(page, newcomer.id, ownPassword);
      await openTab(page, "申請");
      await expect(
        page
          .getByRole("list", { name: "自分の申請" })
          .getByRole("listitem")
          .filter({ hasText: "差し戻し" }),
      ).toBeVisible();
      await requestCorrection(page, "入館の記録で18時の退勤を確かめた");

      await switchUser(page, "E003");
      await openTab(page, /^承認/);
      await pendingRequest(page, newcomer.name, "打刻修正")
        .getByRole("button", { name: "承認する" })
        .click();
      await page.getByRole("button", { name: "承認を確定する" }).click();
      await expect(pendingRequest(page, newcomer.name)).toHaveCount(0);

      // 勤務表は直した時刻で計算し、打刻漏れの印は消える
      await switchUser(page, newcomer.id, ownPassword);
      await openTab(page, "勤務表");
      const row = page
        .getByRole("table", { name: /2026-12の勤務表/ })
        .getByRole("row")
        .filter({ hasText: "2026-12-04" });
      await expect(row.getByRole("cell").nth(3)).toHaveText("18:00");
      await expect(row.getByRole("cell").nth(5)).toHaveText("8:00");
      await expect(row).not.toContainText("打刻漏れ");
      // 差し戻した申請も承認した申請も、打刻の履歴に残る
      await page.locator("summary", { hasText: "打刻の履歴" }).click();
      const history = page
        .getByRole("table", { name: "2026-12の打刻の履歴" })
        .getByRole("row")
        .filter({ hasText: "2026-12-04 18:00" });
      await expect(
        history
          .filter({ hasText: "打刻修正（承認済み）" })
          .getByRole("cell")
          .last(),
      ).toHaveText("使う");
      await expect(
        history
          .filter({ hasText: "打刻修正（差し戻し）" })
          .getByRole("cell")
          .last(),
      ).toHaveText("使わない");
    });

    await test.step("別の人が年次有給休暇を申請し、上長が承認する（AC-E03）", async () => {
      await at(page, "2026-12-08T09:00");
      await switchUser(page, "E004");
      await openTab(page, "申請");
      await page.getByLabel("申請の種類").selectOption({ label: "休暇" });
      await page.getByLabel("対象の日").fill("2026-12-10");
      await page
        .getByLabel("休暇の種類")
        .selectOption({ label: "年次有給休暇" });
      await page.getByLabel("単位").selectOption({ label: "全日" });
      await page.getByLabel(/^理由/).fill("私用");
      await page.getByRole("button", { name: "申請する", exact: true }).click();

      await switchUser(page, "E003");
      await openTab(page, /^承認/);
      await pendingRequest(page, "2026-12-10", "休暇")
        .getByRole("button", { name: "承認する" })
        .click();
      await page.getByRole("button", { name: "承認を確定する" }).click();

      await switchUser(page, "E004");
      await openTab(page, "休暇");
      await expect(
        page
          .getByRole("list", { name: "取得した休暇" })
          .getByText("2026-12-10 年次有給休暇（全日）"),
      ).toBeVisible();
    });

    await test.step("1月の初めに、本人が12月を確定し、上長が承認する（AC-G01）", async () => {
      await at(page, "2027-01-04T09:00");
      await switchUser(page, newcomer.id, ownPassword);
      await openTab(page, "勤務表");
      await page.getByLabel("月", { exact: true }).fill("2026-12");
      await page
        .getByRole("button", { name: "この月の勤務表を確定する" })
        .click();
      await passCloseWarning(page, confirmMonthProceed);
      await expect(page.getByText("締めの状態：本人が確定")).toBeVisible();

      await switchUser(page, "E003");
      await openTab(page, /^承認/);
      await page
        .getByRole("list", { name: "承認待ちの月の確定" })
        .getByRole("listitem")
        .filter({ hasText: newcomer.name })
        .getByRole("button", { name: "月の確定を承認する" })
        .click();
      await passCloseWarning(page, "このまま承認する");
    });

    await test.step("人事が締めて、給与向けのCSVを書き出す（AC-G01 AC-G04 AC-C01）", async () => {
      await switchUser(page, "E002");
      await openTab(page, "締めと出力");
      await page.getByLabel("対象月").fill("2026-12");
      await page
        .getByRole("button", { name: `${newcomer.id}を締める` })
        .click();
      await passCloseWarning(page, "このまま締める");
      await expect(
        page.getByRole("button", { name: `${newcomer.id}の締めを解除する` }),
      ).toBeVisible();

      const downloading = page.waitForEvent("download");
      await page
        .getByRole("button", { name: "給与向けのCSVを書き出す" })
        .click();
      // 試しのデータのほかの人は締めていないので、未確定であることを警告し、確かめてから書き出す。ファイル名に未確定が付く（AC-G08）
      await expect(page.getByRole("alert")).toContainText(
        "まだ締めていない人が",
      );
      await page.getByRole("button", { name: "未確定のまま書き出す" }).click();
      const download = await downloading;
      expect(download.suggestedFilename()).toBe(
        "kynt-ai-payroll-2026-12-未確定.csv",
      );
      const csv = await (await download.createReadStream()).toArray();
      const lines = Buffer.concat(csv).toString("utf8").split(/\r?\n/);
      // 4日出勤、実労働 480+480+600+480=2040分。所定は8時間なので、所定外（法定内の残業）は0分、法定外は3日の120分
      expect(lines.find((line) => line.startsWith(`${newcomer.id},`))).toMatch(
        new RegExp(`^${newcomer.id},${newcomer.name},2026-12,4,2040,0,120,`),
      );
    });

    await test.step("締めた月の打刻は、本人も直せない（AC-G02）", async () => {
      await switchUser(page, newcomer.id, ownPassword);
      await openTab(page, "勤務表");
      await page.getByLabel("月", { exact: true }).fill("2026-12");
      await expect(page.getByText("締めの状態：締め済み")).toBeVisible();
      await requestCorrection(page, "締めた後で直したい");
      await expect(page.getByRole("alert")).toBeVisible();
    });
  },
);

test("確定の前の知らせ 期間の途中の月を確定しようとすると知らせが出て、やめると確定されず、先の月はこのまま進めても確定できない（AC-G12 L-20）", async ({
  page,
}) => {
  await at(page, "2026-12-18T10:00");
  await openWithTestData(page);
  await login(page, "E004");
  await openTab(page, "勤務表");
  const month = page.getByLabel("月", { exact: true });
  const confirm = page.getByRole("button", {
    name: "この月の勤務表を確定する",
  });

  await test.step("12月は期間の途中で、要確認の日もあるので、知らせが出る", async () => {
    await month.fill("2026-12");
    await confirm.click();
    const warning = page
      .getByRole("alert")
      .filter({ hasText: "まだ終わっていません" });
    await expect(warning).toContainText(
      "2026-12分の期間は2026-12-31までで、まだ終わっていません。",
    );
    await expect(warning).toContainText("勤務表に「要確認」の日が");
    await expect(
      warning.getByRole("button", { name: "このまま確定する" }),
    ).toBeVisible();

    await warning.getByRole("button", { name: "やめる" }).click();
    await expect(warning).toBeHidden();
    await expect(page.getByText("締めの状態：未確定")).toBeVisible();
    await expect(confirm).toBeVisible();
  });

  await test.step("期間が始まっていない1月は、このまま確定するを押しても確定できない", async () => {
    await month.fill("2027-01");
    await confirm.click();
    await page
      .getByRole("alert")
      .getByRole("button", { name: "このまま確定する" })
      .click();
    await expect(
      page.getByText(
        "2027-01分は、まだ期間が始まっていないため確定できません。",
      ),
    ).toBeVisible();
    await expect(page.getByText("締めの状態：未確定")).toBeVisible();
  });
});
