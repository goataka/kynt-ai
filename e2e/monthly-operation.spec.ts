import { expect, test, type Page } from "@playwright/test";
import { login, openTab, openWithTestData, switchUser } from "./helpers";

/**
 * 基本の運用を、実際の画面で1か月通して確かめる
 * 試しのデータの会社に新しい人が入り、12月に働いて、1月の初めに締めて給与向けのCSVを出すまで
 * 時計を日本時間の決まった日時に合わせ、役割ごとにログインして操作する
 */

const newcomer = { id: "E012", name: "試験 新人" };
const firstPassword = "e2e-first-pass";
const ownPassword = "e2e-own-pass";

/** 画面の時計を日本時間の日時に合わせる（例 "2026-12-01T09:00"） */
async function at(page: Page, dateTime: string) {
  await page.clock.setFixedTime(new Date(`${dateTime}:00+09:00`));
}

async function punch(page: Page, dateTime: string, kind: string) {
  await at(page, dateTime);
  await page.getByRole("button", { name: kind, exact: true }).click();
  await expect(
    page.getByRole("list", { name: "今日の打刻" }).getByText(kind),
  ).toBeVisible();
}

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
  await page.getByRole("button", { name: "申請する" }).click();
}

test("基本の運用 登録から打刻、申請と承認、休暇、締め、給与向けのCSVまで1か月を通す", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await at(page, "2026-12-01T08:30");
  await openWithTestData(page);

  await test.step("システム管理者が新しい人を登録し、パスワードを発行する（AC-H01 AC-J07）", async () => {
    await login(page, "E001");
    await openTab(page, "従業員");
    await page.getByRole("button", { name: "新しい従業員を登録する" }).click();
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

  await test.step("新しい人が自分のパスワードに変える（AC-J03 AC-J04）", async () => {
    await switchUser(page, newcomer.id, firstPassword);
    await openTab(page, "パスワード");
    await page.getByLabel("今のパスワード").fill(firstPassword);
    await page.getByLabel(/^新しいパスワード/).fill(ownPassword);
    await page.getByRole("button", { name: "変える" }).click();
    await expect(page.getByText("パスワードを変えました。")).toBeVisible();
    await switchUser(page, newcomer.id, ownPassword);
  });

  await test.step("12月1日から4日まで打刻する。3日は20時まで残業し、4日は退勤を忘れる（AC-C01 AC-C14）", async () => {
    await workDay(page, "2026-12-01", "18:00");
    await workDay(page, "2026-12-02", "18:00");
    await workDay(page, "2026-12-03", "20:00");
    await workDay(page, "2026-12-04", null);
  });

  await test.step("残業と打刻修正を申請する（AC-D01 AC-D04）", async () => {
    await at(page, "2026-12-07T09:00");
    await openTab(page, "申請");
    await page.getByLabel("申請の種類").selectOption({ label: "残業" });
    await page.getByLabel("対象の日").fill("2026-12-03");
    await page.getByLabel("時間", { exact: true }).fill("2");
    await page.getByLabel("分", { exact: true }).fill("0");
    await page.getByLabel(/^理由/).fill("見積もりの締め切り");
    await page.getByRole("button", { name: "申請する" }).click();

    await requestCorrection(page, "退勤を押し忘れた");
    await expect(
      page.getByRole("list", { name: "自分の申請" }).getByText(/承認待ち/),
    ).toHaveCount(2);
  });

  await test.step("上長が残業を承認し、打刻修正は差し戻す（AC-D01 AC-D06）", async () => {
    await switchUser(page, "E003");
    await openTab(page, /^承認/);
    await pendingRequest(page, newcomer.name, "残業")
      .getByRole("button", { name: "承認する" })
      .click();
    const correction = pendingRequest(page, newcomer.name, "打刻修正");
    await correction
      .getByLabel(/^コメント/)
      .fill("退勤した時刻を、入館の記録で確かめてください");
    await correction.getByRole("button", { name: "差し戻す" }).click();
    await expect(pendingRequest(page, newcomer.name)).toHaveCount(0);
  });

  await test.step("本人が差し戻しを見て申請し直し、上長が承認する（AC-D05）", async () => {
    await switchUser(page, newcomer.id, ownPassword);
    await openTab(page, "申請");
    await expect(
      page.getByRole("list", { name: "自分の申請" }).getByText(/差し戻し/),
    ).toBeVisible();
    await requestCorrection(page, "入館の記録で18時の退勤を確かめた");

    await switchUser(page, "E003");
    await openTab(page, /^承認/);
    await pendingRequest(page, newcomer.name, "打刻修正")
      .getByRole("button", { name: "承認する" })
      .click();
    await expect(pendingRequest(page, newcomer.name)).toHaveCount(0);
  });

  await test.step("別の人が年次有給休暇を申請し、上長が承認する（AC-E03）", async () => {
    await at(page, "2026-12-08T09:00");
    await switchUser(page, "E004");
    await openTab(page, "申請");
    await page.getByLabel("申請の種類").selectOption({ label: "休暇" });
    await page.getByLabel("対象の日").fill("2026-12-10");
    await page.getByLabel("休暇の種類").selectOption({ label: "年次有給休暇" });
    await page.getByLabel("単位").selectOption({ label: "全日" });
    await page.getByLabel(/^理由/).fill("私用");
    await page.getByRole("button", { name: "申請する" }).click();

    await switchUser(page, "E003");
    await openTab(page, /^承認/);
    await pendingRequest(page, "2026-12-10", "休暇")
      .getByRole("button", { name: "承認する" })
      .click();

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
    await expect(page.getByText("締めの状態：本人が確定")).toBeVisible();

    await switchUser(page, "E003");
    await openTab(page, /^承認/);
    await page
      .getByRole("list", { name: "承認待ちの月の確定" })
      .getByRole("listitem")
      .filter({ hasText: newcomer.name })
      .getByRole("button", { name: "月の確定を承認する" })
      .click();
  });

  await test.step("人事が締めて、給与向けのCSVを書き出す（AC-G01 AC-G04 AC-C01）", async () => {
    await switchUser(page, "E002");
    await openTab(page, "締めと出力");
    await page.getByLabel("対象月").fill("2026-12");
    await page.getByRole("button", { name: `${newcomer.id}を締める` }).click();
    await expect(
      page.getByRole("button", { name: `${newcomer.id}の締めを解除する` }),
    ).toBeVisible();

    const downloading = page.waitForEvent("download");
    await page.getByRole("button", { name: "給与向けのCSVを書き出す" }).click();
    const download = await downloading;
    // 試しのデータのほかの人は締めていないので、ファイル名に未確定が付く（AC-G08）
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
});
