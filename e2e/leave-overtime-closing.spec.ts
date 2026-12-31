import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  at,
  login,
  openTab,
  openWithTestData,
  punch,
  passCloseWarning,
  switchUser,
  testPassword,
  confirmMonthProceed,
} from "./helpers";

/**
 * 休暇、36協定、裁量労働、締めの期間、退職した上長の扱いを、利用者の役割ごとの画面の流れで確かめる
 * 計画の 12/18「画面の自動確認を広げる」（R-01）。試しのデータの場面は docs/requirements/test-data.md
 * 時計を日本時間の決まった日時に合わせ、役割ごとにログインして操作する
 */

/**
 * お知らせの欄を閉じ、人と同じようにマウスを次に押す所へ動かす
 * 動かさずに同じ所を押すと、続けて押した分として2秒の間は受けない。下に来るログアウトを押さないための守り（AC-K107）
 */
async function closeNotices(page: Page) {
  await page
    .getByRole("dialog", { name: "お知らせ" })
    .getByRole("button", { name: "閉じる" })
    .click();
  await page.mouse.move(0, 0);
}

/** 上の帯のお知らせを開き、知らせがその人に出ていることを見て閉じる。帯に出すのは1件だけなので、欄で見る（AC-K45、AC-K107） */
async function expectNotice(page: Page, text: string) {
  await page.getByRole("button", { name: /^お知らせ \d+件$/ }).click();
  const panel = page.getByRole("dialog", { name: "お知らせ" });
  await expect(panel).toContainText(text);
  await closeNotices(page);
}

/**
 * 従業員の欄で、当てはまる人だけの項目のまとまりを、見出しを押して開く。開いていれば押さない（AC-K74）
 */
async function openDisclosure(page: Page, summary: string) {
  const details = page.locator("details.form-disclosure", {
    has: page.locator("summary", { hasText: summary }),
  });
  if ((await details.getAttribute("open")) === null) {
    await details.locator("summary").click();
  }
  await expect(details).toHaveAttribute("open", "");
}

/** 知らせが出ていないこと。帯に出ない知らせもあるので、お知らせの欄を開いて全部を見る */
async function expectNoNotice(page: Page, text: string) {
  await page.getByRole("button", { name: /^お知らせ( \d+件)?$/ }).click();
  const panel = page.getByRole("dialog", { name: "お知らせ" });
  await expect(panel).toBeVisible();
  await expect(page.getByText(text, { exact: true })).toHaveCount(0);
  await closeNotices(page);
}

function pendingRequest(page: Page, ...texts: string[]) {
  let item = page
    .getByRole("list", { name: "承認待ちの申請" })
    .getByRole("listitem");
  for (const text of texts) item = item.filter({ hasText: text });
  return item;
}

function tableRow(table: Locator, ...texts: string[]) {
  let row = table.getByRole("row");
  for (const text of texts) row = row.filter({ hasText: text });
  return row;
}

async function requestOvertime(page: Page, date: string, reason: string) {
  await openTab(page, "申請");
  await page.getByLabel("申請の種類").selectOption({ label: "残業" });
  await page.getByLabel("対象の日").fill(date);
  await page.getByLabel("時間", { exact: true }).fill("2");
  await page.getByLabel("分", { exact: true }).fill("0");
  await page.getByLabel(/^理由/).fill(reason);
  await page.getByRole("button", { name: "申請する", exact: true }).click();
  await expect(page.getByText("申請しました。")).toBeVisible();
}

async function confirmMonth(page: Page, month: string) {
  await openTab(page, "勤務表");
  await page.getByLabel("月", { exact: true }).fill(month);
  await page.getByRole("button", { name: "この月の勤務表を確定する" }).click();
  await passCloseWarning(page, confirmMonthProceed);
  await expect(page.getByText("締めの状態：本人が確定")).toBeVisible();
}

function pendingClose(page: Page, name: string) {
  return page
    .getByRole("list", { name: "承認待ちの月の確定" })
    .getByRole("listitem")
    .filter({ hasText: name });
}

test(
  "休暇 半日の年休を申請して上長が承認すると、予定を引いた残りが0.5日減り、年5日には予定として出て、休んだ日から取得に入り、期限の3か月前から本人、上長、人事に知らせが出て、管理簿に取得日と取得日数が出る（AC-E03 AC-E04 AC-E05 AC-E12 AC-E27 AC-E28 AC-E29 L-12 L-15 L-22）",
  { tag: ["@UC-04", "@UC-09", "@P-02", "@P-04"] },
  async ({ page }) => {
    test.setTimeout(120_000);
    const fiveDayNotice =
      "山本 さくら（E007）は、年次有給休暇をあと3.5日、2027-09-30までに取る必要があります。";
    await at(page, "2026-12-21T09:00");
    await openWithTestData(page);

    await test.step("午前半休と午後半休を1回ずつ取った人は、10日の付与から1日減って9日残る（AC-E03 AC-E12）", async () => {
      await login(page, "E007");
      await openTab(page, /^休暇$/);
      await expect(
        page.getByText("年次有給休暇の今日の時点の残り：9日"),
      ).toBeVisible();
      await expect(
        page.getByText("年次有給休暇の承認済みの予定を引いた残り：9日"),
      ).toBeVisible();
      await expect(page.getByRole("list", { name: "年5日の取得" })).toHaveText(
        "2026-10-01の付与：2027-09-30までに1日取得（5日に足りない）",
      );
    });

    await test.step("本人が午後半休を申請し、上長が承認する（AC-E03）", async () => {
      await openTab(page, "申請");
      await page.getByLabel("申請の種類").selectOption({ label: "休暇" });
      await page.getByLabel("対象の日").fill("2026-12-25");
      await page
        .getByLabel("休暇の種類")
        .selectOption({ label: "年次有給休暇" });
      await page.getByLabel("単位").selectOption({ label: "午後半休" });
      await page.getByLabel(/^理由/).fill("私用");
      await page.getByRole("button", { name: "申請する", exact: true }).click();
      await expect(page.getByText("申請しました。")).toBeVisible();
      // 承認待ちは、どちらの残りにも入れない（AC-E28）
      await expect(
        page.getByText(
          "承認待ちの年次有給休暇0.5日は、どちらの残りにも入れていません。",
        ),
      ).toBeVisible();

      await switchUser(page, "E003");
      await openTab(page, /^承認/);
      await pendingRequest(page, "山本 さくら", "2026-12-25", "休暇")
        .getByRole("button", { name: "承認する" })
        .click();
      await page.getByRole("button", { name: "承認を確定する" }).click();
      await expect(pendingRequest(page, "山本 さくら")).toHaveCount(0);
    });

    await test.step("本人の休暇の画面で、予定を引いた残りがすぐに8.5日になり、年5日には予定として出る。休んだ日から、今日の時点の残りは8.5日、年5日の取得は1.5日になる（AC-E03 AC-E12 AC-E28 AC-E29）", async () => {
      await switchUser(page, "E007");
      await openTab(page, /^休暇$/);
      await expect(
        page
          .getByRole("list", { name: "取得した休暇" })
          .getByText("2026-12-25 年次有給休暇（午後半休）"),
      ).toBeVisible();
      // 先の日の休暇は、その日が来るまで年5日の取得に数えない（AC-E29）
      await expect(page.getByRole("list", { name: "年5日の取得" })).toHaveText(
        "2026-10-01の付与：2027-09-30までに1日取得、0.5日予定（5日に足りない）",
      );
      // 今日の時点の残りは、その日までに取った分で数える。予定を引いた残りは、先の日の承認済みの分も引く
      await expect(
        page.getByText("年次有給休暇の今日の時点の残り：9日"),
      ).toBeVisible();
      await expect(
        page.getByText(
          "年次有給休暇の承認済みの予定を引いた残り：8.5日（今日より後の承認済みの休暇0.5日を引いた数）",
        ),
      ).toBeVisible();
      await at(page, "2026-12-25T09:00");
      await switchUser(page, "E007");
      await openTab(page, /^休暇$/);
      await expect(
        page.getByText("年次有給休暇の今日の時点の残り：8.5日"),
      ).toBeVisible();
      await expect(
        page.getByText("年次有給休暇の承認済みの予定を引いた残り：8.5日"),
      ).toBeVisible();
      await expect(page.getByRole("list", { name: "年5日の取得" })).toHaveText(
        "2026-10-01の付与：2027-09-30までに1.5日取得（5日に足りない）",
      );
    });

    await test.step("期限の3か月前の前の日は、年5日の知らせが出ない（AC-E04）", async () => {
      await at(page, "2027-06-30T09:00");
      await switchUser(page, "E007");
      await expectNoNotice(page, fiveDayNotice);
    });

    await test.step("期限の3か月前から、本人、上長、人事に年5日の知らせが出て、ほかの人には出ない（AC-E04 L-12）", async () => {
      await at(page, "2027-07-01T09:00");
      await switchUser(page, "E007");
      await expectNotice(page, fiveDayNotice);
      await switchUser(page, "E003");
      await expectNotice(page, fiveDayNotice);
      await switchUser(page, "E002");
      await expectNotice(page, fiveDayNotice);
      await switchUser(page, "E004");
      await expectNoNotice(page, fiveDayNotice);
    });

    await test.step("人事の管理簿に、基準日、付与日数、半日の分かる取得日、0.5日で数えた取得日数が出る（AC-E05 L-22）", async () => {
      await switchUser(page, "E002");
      await openTab(page, /^休暇$/);
      const row = tableRow(
        page.getByRole("table", { name: "年次有給休暇の管理簿" }),
        "E007",
        "2026-10-01",
      );
      await expect(row.getByRole("cell")).toHaveText([
        "E007",
        "山本 さくら",
        "2026-10-01",
        "8.5日",
        "10日",
        "2026-12-17（午前半休）、2026-12-18（午後半休）、2026-12-25（午後半休）",
        "1.5日",
        "1.5日",
        "",
      ]);
    });

    await test.step("2023-10-01の付与は、期間の満了から3年の2027-09-30まで管理簿に出て、2027-10-01からは出ない（AC-E27 L-22）", async () => {
      const ledgerRow = () =>
        tableRow(
          page.getByRole("table", { name: "年次有給休暇の管理簿" }),
          "E001",
          "2023-10-01",
        );
      await at(page, "2027-09-30T09:00");
      await switchUser(page, "E002");
      await openTab(page, /^休暇$/);
      await page.getByLabel(/^前の基準日も出す/).check();
      await expect(ledgerRow()).toHaveCount(1);

      await at(page, "2027-10-01T09:00");
      await switchUser(page, "E002");
      await openTab(page, /^休暇$/);
      await page.getByLabel(/^前の基準日も出す/).check();
      await expect(
        tableRow(
          page.getByRole("table", { name: "年次有給休暇の管理簿" }),
          "E001",
          "2024-10-01",
        ),
      ).toHaveCount(1);
      await expect(ledgerRow()).toHaveCount(0);
    });
  },
);

test("月80時間 週40時間を超えた時間が80時間を超えた人の時間は、36協定の画面で人事に出て、上長には出ない（AC-F07 L-41）", async ({
  page,
}) => {
  // 試しのデータの E004 の2026年3月は、週40時間を超えた時間が90時間。上長は E003
  await at(page, "2026-12-25T09:00");
  await openWithTestData(page);
  const march = (viewer: string) =>
    test.step(`${viewer} が36協定の画面で2026年3月を開く`, async () => {
      await openTab(page, "36協定");
      await page.getByLabel("月", { exact: true }).fill("2026-03");
    });
  const table = () =>
    page.getByRole("table", { name: "2026-03の時間外と休日労働" });

  await login(page, "E002");
  await march("人事の E002");
  await expect(
    table().getByRole("columnheader", { name: "週40時間を超えた時間" }),
  ).toBeVisible();
  await expect(tableRow(table(), "E004")).toContainText(
    "月80時間を超えています",
  );

  await switchUser(page, "E003");
  await march("上長の E003");
  await expect(tableRow(table(), "E004")).toBeVisible();
  await expect(
    table().getByRole("columnheader", { name: "週40時間を超えた時間" }),
  ).toHaveCount(0);
  await expect(tableRow(table(), "E004")).not.toContainText(
    "月80時間を超えています",
  );
});

test(
  "36協定 時間外が月45時間に近づいた人の予告が、本人、上長、代理承認者、人事に出て、ほかの人には出ない。月が変わっても、その人の前の月を締めるまで出る（AC-F01 AC-F17 L-04）",
  { tag: ["@UC-02", "@UC-07", "@UC-13", "@P-01", "@P-03", "@P-06"] },
  async ({ page }) => {
    test.setTimeout(120_000);
    // 試しのデータの E011 は、12月1日から24日の平日に2時間ずつ残業し、時間外が36時間になる
    const warning =
      "吉田 美咲（E011）：2026-12の時間外が36時間になり、月45時間の上限に近づいています。";
    await at(page, "2026-12-25T09:00");
    await openWithTestData(page);

    await test.step("月45時間の8割の36時間に達した人の予告が、本人、上長、代理承認者、人事に出る（AC-F01 L-04）", async () => {
      await login(page, "E011");
      await expectNotice(page, warning);
      // 店舗の上長 E008 と、その代理承認者 E003
      for (const viewer of ["E008", "E003", "E002"]) {
        await switchUser(page, viewer);
        await expectNotice(page, warning);
      }
      await openTab(page, "36協定");
      await expect(
        tableRow(
          page.getByRole("table", { name: "2026-12の時間外と休日労働" }),
          "E011",
        ),
      ).toContainText("36:00");
    });

    await test.step("承認者でない人には出ない（AC-F01）", async () => {
      await switchUser(page, "E004");
      await expectNoNotice(page, warning);
    });

    await test.step("1月になっても、12月を締めるまでは本人と上長に12月の分が出る（AC-F17 L-04）", async () => {
      await at(page, "2027-01-05T09:00");
      await switchUser(page, "E011");
      await expectNotice(page, warning);
      await switchUser(page, "E008");
      await expectNotice(page, warning);
    });

    await test.step("本人が確定し、上長が承認し、人事が12月を締める（AC-G01）", async () => {
      await switchUser(page, "E011");
      await confirmMonth(page, "2026-12");

      await switchUser(page, "E008");
      await openTab(page, /^承認/);
      await pendingClose(page, "吉田 美咲")
        .getByRole("button", { name: "月の確定を承認する" })
        .click();
      await passCloseWarning(page, "このまま承認する");
      await expect(pendingClose(page, "吉田 美咲")).toHaveCount(0);

      await switchUser(page, "E002");
      await openTab(page, "締めと出力");
      await page.getByLabel("対象月").fill("2026-12");
      await page.getByRole("button", { name: "E011を締める" }).click();
      await passCloseWarning(page, "このまま締める");
      await expect(
        page.getByRole("button", { name: "E011の締めを解除する" }),
      ).toBeVisible();
    });

    await test.step("締めた後は、本人にも上長にも人事にも12月の分は出ない（AC-F17）", async () => {
      await expectNoNotice(page, warning);
      await switchUser(page, "E011");
      await expectNoNotice(page, warning);
      await switchUser(page, "E008");
      await expectNoNotice(page, warning);
    });
  },
);

test(
  "裁量労働 みなし9時間の人が月曜から金曜に働き、所定休日の土曜に4時間働くと、週40時間を超えた土曜の4時間が法定外として勤務表に出る（AC-C26 L-09 L-01）",
  { tag: ["@UC-13", "@P-06"] },
  async ({ page }) => {
    test.setTimeout(120_000);
    // 試しのデータの E006 は12月16日に打刻があるので、その後の週で打刻する（前の打刻より早い時刻では打刻できない）
    await at(page, "2026-12-21T08:30");
    await openWithTestData(page);
    await login(page, "E006");

    await test.step("12月21日の月曜から25日の金曜まで9時から18時（休憩1時間）、26日の土曜に10時から14時まで打刻する", async () => {
      for (const date of [
        "2026-12-21",
        "2026-12-22",
        "2026-12-23",
        "2026-12-24",
        "2026-12-25",
      ]) {
        await punch(page, `${date}T09:00`, "出勤");
        await punch(page, `${date}T12:00`, "休憩の開始");
        await punch(page, `${date}T13:00`, "休憩の終了");
        await punch(page, `${date}T18:00`, "退勤");
      }
      await punch(page, "2026-12-26T10:00", "出勤");
      await punch(page, "2026-12-26T14:00", "退勤");
    });

    /** 勤務表の日の行の、区分、実労働、所定外、法定外、所定休日の欄 */
    async function expectDay(
      page: Page,
      date: string,
      expected: Readonly<{
        dayType: string;
        actual: string;
        overtime: string;
        scheduledHoliday: string;
      }>,
    ) {
      const table = page.getByRole("table", {
        name: "渡辺 拓也さんの2026-12の勤務表",
      });
      // 時間の無い詳しい列は隠れるので、列は見出しの名前で探す（AC-K77）
      const headers = await table.getByRole("columnheader").allTextContents();
      const cells = tableRow(table, date).getByRole("cell");
      const cell = (name: string) => cells.nth(headers.indexOf(name));
      await expect(cell("区分")).toHaveText(expected.dayType);
      await expect(cell("実労働")).toHaveText(expected.actual);
      // 裁量労働には所定外が無いので、所定外の列は出ない
      expect(headers).not.toContain("所定外");
      await expect(cell("法定外")).toHaveText(expected.overtime);
      await expect(cell("所定休日")).toHaveText(expected.scheduledHoliday);
    }

    async function expectWeek(page: Page) {
      // 労働日はみなし9時間で数え、1日8時間を超えた1時間ずつが法定外
      for (const date of [
        "2026-12-21",
        "2026-12-22",
        "2026-12-23",
        "2026-12-24",
        "2026-12-25",
      ]) {
        await expectDay(page, date, {
          dayType: "出勤日",
          actual: "8:00",
          overtime: "1:00",
          scheduledHoliday: "",
        });
      }
      // 労働日のみなし45時間から1日8時間を超えた5時間を除くと40時間。土曜の実際の4時間は、同じ時間を重ねずに週40時間を超えた法定外
      await expectDay(page, "2026-12-26", {
        dayType: "所定休日",
        actual: "4:00",
        overtime: "4:00",
        scheduledHoliday: "4:00",
      });
    }

    await test.step("本人の勤務表に、平日の1時間ずつと土曜の4時間が法定外として出る（AC-C26 L-09）", async () => {
      await at(page, "2026-12-28T09:00");
      await switchUser(page, "E006");
      await openTab(page, "勤務表");
      await page.getByLabel("月", { exact: true }).fill("2026-12");
      await expect(page.getByText("勤務形態：")).toContainText("裁量労働");
      await expectWeek(page);
    });

    await test.step("上長が部下の勤務表を開いても、同じ法定外が出る（AC-C26）", async () => {
      await switchUser(page, "E003");
      await openTab(page, "勤務表");
      await page.getByLabel("対象の人").selectOption("E006");
      await page.getByLabel("月", { exact: true }).fill("2026-12");
      await expectWeek(page);
    });
  },
);

test(
  "締めの期間 締めた月があると締め日は変えられず理由が出る。締めを解除して締め日を20日にすると、12月21日には勤務表、36協定、シフト、締めと出力で1月分が出て、締めていない人がいる1月分のCSVには未確定が付く（AC-G03 AC-G05 AC-G07 AC-G08 L-20 L-21）",
  { tag: ["@UC-03", "@P-02"] },
  async ({ page }) => {
    test.setTimeout(120_000);
    await at(page, "2026-12-21T09:00");
    await openWithTestData(page);
    await login(page, "E002");
    await openTab(page, "締めと出力");
    // 締め日の設定は、画面の中の「取り込みと設定」にある（AC-G24）
    await page.getByRole("button", { name: "取り込みと設定" }).click();

    await test.step("E004 の11月を締めてあるので、締め日を20日に変えられず、理由が出る（AC-G05 L-21）", async () => {
      await page.getByRole("combobox", { name: /^締め日/ }).selectOption("20");
      await page.getByRole("button", { name: "締め日を決める" }).click();
      await expect(page.getByRole("alert")).toContainText(
        "締めた月が1件あるので、締め日は変えられません（最も古いのは E004 の 2026-11分）。",
      );
    });

    await test.step("人事が理由を書いて11月の締めを解除すると、締め日を20日にできる（AC-G03 AC-G05）", async () => {
      await page.getByRole("button", { name: "締めの状況" }).click();
      await page.getByLabel("対象月").fill("2026-11");
      await page.getByRole("button", { name: "E004の締めを解除する" }).click();
      await page
        .getByLabel("E004の解除の理由")
        .fill("締め日を20日に変えるため");
      await page.getByRole("button", { name: "締めの解除を確定する" }).click();
      await expect(
        page.getByRole("button", { name: "E004の締めを解除する" }),
      ).toHaveCount(0);

      await page.getByRole("button", { name: "取り込みと設定" }).click();
      await page.getByRole("combobox", { name: /^締め日/ }).selectOption("20");
      await page.getByRole("button", { name: "締め日を決める" }).click();
      await expect(page.getByRole("alert")).toHaveCount(0);
      await expect(page.getByRole("combobox", { name: /^締め日/ })).toHaveValue(
        "20",
      );
    });

    await test.step("12月21日に開くと、勤務表は12月21日から1月20日の1月分が出る（AC-G07）", async () => {
      await openTab(page, "勤務表");
      await expect(page.getByLabel("月", { exact: true })).toHaveValue(
        "2027-01",
      );
      await expect(
        page.getByText("集計期間：2026-12-21から2027-01-20"),
      ).toBeVisible();
    });

    await test.step("36協定とシフトの画面も1月分が出る（AC-G07）", async () => {
      await openTab(page, "36協定");
      await expect(page.getByLabel("月", { exact: true })).toHaveValue(
        "2027-01",
      );
      await expect(
        page.getByRole("table", { name: "2027-01の時間外と休日労働" }),
      ).toBeVisible();

      await openTab(page, "シフト");
      await expect(page.getByLabel("月", { exact: true })).toHaveValue(
        "2027-01",
      );
      await expect(
        page.getByText("集計期間：2026-12-21から2027-01-20"),
      ).toBeVisible();
    });

    await test.step("締めと出力も1月分が出て、締めていない人の数と未確定であることが出て、押すと警告し、確かめて書き出したCSVのファイル名に未確定が付く（AC-G07 AC-G08 L-20）", async () => {
      await openTab(page, "締めと出力");
      await expect(page.getByLabel("対象月")).toHaveValue("2027-01");
      await expect(
        page.getByText("集計期間：2026-12-21から2027-01-20"),
      ).toBeVisible();
      await expect(
        page.getByRole("note").filter({ hasText: "締めていない人" }),
      ).toContainText(
        "締めていない人が31人います。その人の数は未確定で、締めるまでに変わることがあります。",
      );
      const downloading = page.waitForEvent("download");
      await page
        .getByRole("button", { name: "給与向けのCSVを書き出す" })
        .click();
      await expect(page.getByRole("alert")).toContainText(
        "2027-01分は、まだ締めていない人が31人います",
      );
      await page.getByRole("button", { name: "未確定のまま書き出す" }).click();
      expect((await downloading).suggestedFilename()).toBe(
        "kynt-ai-payroll-2027-01-未確定.csv",
      );
    });
  },
);

test(
  "退職した上長 上長は退職日の当日まで部下の申請を承認でき、翌日からはログインできず、部下の申請と月の確定は代理承認者に移る（AC-D18 AC-H03 L-04 L-20 L-30）",
  { tag: ["@UC-06", "@P-03"] },
  async ({ page }) => {
    test.setTimeout(120_000);
    await at(page, "2026-12-18T09:00");
    await openWithTestData(page);

    await test.step("人事が店舗の上長 E008 の退職日を12月20日にする（AC-H01）", async () => {
      await login(page, "E002");
      await openTab(page, "従業員");
      await page.getByRole("button", { name: "E008を変える" }).click();
      await page.getByLabel("退職日（無ければ空）").fill("2026-12-20");
      await page.getByRole("button", { name: "保存する" }).click();
      await expect(
        tableRow(
          page.getByRole("table", { name: "従業員の一覧" }),
          "中村 浩二 E008",
        ),
      ).toContainText("2026-12-20");
    });

    await test.step("退職日の当日は、上長が部下の申請を承認する（AC-D18）", async () => {
      await at(page, "2026-12-20T09:00");
      await switchUser(page, "E011");
      await requestOvertime(page, "2026-12-18", "棚卸しの準備");

      await switchUser(page, "E008");
      await openTab(page, /^承認/);
      await pendingRequest(page, "吉田 美咲", "2026-12-18", "残業")
        .getByRole("button", { name: "承認する" })
        .click();
      await page.getByRole("button", { name: "承認を確定する" }).click();
      await expect(pendingRequest(page, "吉田 美咲")).toHaveCount(0);
    });

    await test.step("退職日の翌日は、上長はログインできない（AC-H03 L-30）", async () => {
      await at(page, "2026-12-21T09:00");
      await switchUser(page, "E011");
      await requestOvertime(page, "2026-12-21", "棚卸し");

      await page.getByRole("button", { name: "ログアウト" }).click();
      await page.getByLabel("従業員番号", { exact: true }).fill("E008");
      await page.getByLabel("パスワード", { exact: true }).fill(testPassword);
      await page.getByRole("button", { name: "ログイン" }).click();
      await expect(page.getByRole("alert")).toHaveText(
        "従業員番号かパスワードが違います。",
      );
    });

    await test.step("部下の申請は、代理承認者 E003 が承認する（AC-D18）", async () => {
      // 前のログインの失敗の知らせは、次のログインを始めた時に消える。login は、ログインした時に知らせが無いことも確かめる（AC-J04）
      await login(page, "E003");
      await openTab(page, /^承認/);
      await pendingRequest(page, "吉田 美咲", "2026-12-21", "残業")
        .getByRole("button", { name: "承認する" })
        .click();
      await page.getByRole("button", { name: "承認を確定する" }).click();
      await expect(pendingRequest(page, "吉田 美咲")).toHaveCount(0);
    });

    await test.step("部下の12月の確定も、代理承認者 E003 が承認する（AC-D18 AC-G01 L-20）", async () => {
      await at(page, "2027-01-04T09:00");
      await switchUser(page, "E011");
      await confirmMonth(page, "2026-12");

      await switchUser(page, "E003");
      await openTab(page, /^承認/);
      await pendingClose(page, "吉田 美咲")
        .getByRole("button", { name: "月の確定を承認する" })
        .click();
      await passCloseWarning(page, "このまま承認する");
      await expect(pendingClose(page, "吉田 美咲")).toHaveCount(0);

      await switchUser(page, "E011");
      await openTab(page, "勤務表");
      await page.getByLabel("月", { exact: true }).fill("2026-12");
      await expect(page.getByText("締めの状態：上長が承認")).toBeVisible();
    });
  },
);

test(
  "副業・兼業 人事が自社が後の副業を設定すると、自社の上限を超えると本人に知らせる（AC-H16 AC-F21 L-56）",
  { tag: ["@UC-05", "@P-02"] },
  async ({ page }) => {
    await at(page, "2026-12-18T09:00");
    await openWithTestData(page);

    await test.step("上限の合計が80時間を超えると保存できない（AC-H16）", async () => {
      await login(page, "E002");
      await openTab(page, "従業員");
      await page.getByRole("button", { name: "E004を変える" }).click();
      await openDisclosure(page, "ほかの勤め先、災害の復旧");
      await page
        .getByLabel("ほかの会社での勤務")
        .selectOption({ label: "自社が後に契約（自社の時間はすべて法定外）" });
      await page.getByLabel("自社の上限（月の時間）").fill("45");
      await page.getByLabel("相手の会社の上限（月の時間）").fill("36");
      await page.getByLabel("副業の開始日（必須）").fill("2026-12-01");
      await page.getByRole("button", { name: "保存する" }).click();
      await expect(page.getByRole("alert")).toContainText("合計を80時間以内");
    });

    await test.step("合計が80時間以内なら保存できる（AC-H16）", async () => {
      await page.getByLabel("自社の上限（月の時間）").fill("10");
      await page.getByLabel("相手の会社の上限（月の時間）").fill("70");
      await page.getByRole("button", { name: "保存する" }).click();
      await expect(page.getByRole("alert")).toHaveCount(0);
    });

    await test.step("本人に、自社の上限を超えたことを知らせる（AC-F21）", async () => {
      await switchUser(page, "E004");
      await expect(
        page.getByText(/自社の上限10時間を超えました/).first(),
      ).toBeVisible();
    });
  },
);

test(
  "自動車の運転の業務 人事が印を付けて保存すると、開き直しても印が残る（AC-H18 L-52）",
  { tag: ["@UC-05", "@P-02"] },
  async ({ page }) => {
    await at(page, "2026-12-18T09:00");
    await openWithTestData(page);
    await login(page, "E002");
    await openTab(page, "従業員");
    await page.getByRole("button", { name: "E004を変える" }).click();
    await page.getByLabel("自動車の運転の業務").check();
    await page.getByRole("button", { name: "保存する" }).click();
    await expect(page.getByRole("alert")).toHaveCount(0);

    await page.getByRole("button", { name: "E004を変える" }).click();
    await expect(page.getByLabel("自動車の運転の業務")).toBeChecked();
  },
);

test(
  "人ごとの休日の曜日 人事が会社と違う曜日を決めて保存すると、開き直しても曜日が残る（AC-H19 L-03）",
  { tag: ["@UC-05", "@P-02"] },
  async ({ page }) => {
    await at(page, "2026-12-18T09:00");
    await openWithTestData(page);
    await login(page, "E002");
    await openTab(page, "従業員");
    await page.getByRole("button", { name: "E006を変える" }).click();
    await openDisclosure(page, "人ごとの休日の曜日");
    await page.getByLabel("会社と違う曜日に休む").check();
    // 所定休日の土曜を法定休日にすると、重なりを断り、外す欄が画面に残る
    await page.getByLabel("この人の法定休日の曜日").selectOption("土曜");
    await page.getByRole("button", { name: "保存する" }).click();
    await expect(page.getByRole("alert")).toContainText(
      "土曜は所定休日の曜日なので、法定休日の曜日にできません。",
    );
    const scheduled = page.getByRole("group", {
      name: "この人の所定休日の曜日",
    });
    await scheduled.getByLabel("土曜").uncheck();
    await page.getByLabel("この人の法定休日の曜日").selectOption("水曜");
    await scheduled.getByLabel("土曜").check();
    await page.getByRole("button", { name: "保存する" }).click();
    await expect(page.getByRole("alert")).toHaveCount(0);

    await page.getByRole("button", { name: "E006を変える" }).click();
    await expect(page.getByLabel("会社と違う曜日に休む")).toBeChecked();
    await expect(page.getByLabel("この人の法定休日の曜日")).toHaveValue("3");
  },
);

test(
  "夜勤の回数 夜勤の人の勤務表の月の合計に、深夜を含む勤務の日数が出る（AC-F23 L-57）",
  { tag: ["@UC-11", "@P-05"] },
  async ({ page }) => {
    await at(page, "2026-12-25T12:00");
    await openWithTestData(page);
    await login(page, "E009");
    await openTab(page, "勤務表");
    const totals = page.locator("dl.totals");
    await expect(totals.getByText("深夜を含む勤務の日数")).toBeVisible();
    await expect(
      totals.locator("dt:has-text('深夜を含む勤務の日数') + dd"),
    ).toHaveText("4日");
  },
);

test(
  "訪問の打刻 訪問先の名前を入れて訪問の開始と終了を押すと、今の状態と今日の打刻に訪問先が出る（AC-A08 L-58）",
  { tag: ["@UC-08", "@P-05"] },
  async ({ page }) => {
    await openWithTestData(page);
    await login(page, "E010");
    await page.getByRole("button", { name: "出勤", exact: true }).click();
    await expect(page.getByRole("button", { name: "訪問の開始" })).toHaveCount(
      0,
    );
    await page.getByLabel("場所の名前（任意）").fill("A地区1");
    await page.getByRole("button", { name: "訪問の開始" }).click();
    await expect(page.getByText("訪問中（A地区1、")).toBeVisible();
    // 訪問の開始の後は、場所の名前の欄が空になる。次の訪問先を入れるまで、訪問の開始は出ない
    await expect(page.getByLabel("場所の名前（任意）")).toHaveValue("");
    await page.getByRole("button", { name: "訪問の終了" }).click();
    await expect(page.getByText(/移動中（/)).toBeVisible();
    await expect(page.getByRole("button", { name: "訪問の開始" })).toHaveCount(
      0,
    );
    await page.getByLabel("場所の名前（任意）").fill("B地区2");
    await page.getByRole("button", { name: "訪問の開始" }).click();
    await expect(page.getByText("訪問中（B地区2、")).toBeVisible();
    await expect(
      page
        .getByRole("list", { name: "今日の打刻" })
        .getByText(/訪問の開始（出社、A地区1）/),
    ).toBeVisible();
  },
);

test(
  "給与向けの列 締めと出力の集計に、所属、勤務形態、勤務形態の種類の列が出る（AC-G13 L-20）",
  { tag: ["@UC-17", "@P-02"] },
  async ({ page }) => {
    await at(page, "2026-12-18T09:00");
    await openWithTestData(page);
    await login(page, "E002");
    await openTab(page, "締めと出力");
    await page
      .getByRole("combobox", { name: "列" })
      .selectOption({ label: "すべての列（CSVと同じ）" });
    const table = page.getByRole("table", { name: /給与向けの集計/ });
    await expect(
      table.getByRole("columnheader", { name: "勤務形態の種類" }),
    ).toBeVisible();
    await expect(table.getByRole("row", { name: /E004/ })).toContainText(
      "開発",
    );
  },
);
