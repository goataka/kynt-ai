import { expect, test } from "@playwright/test";
import {
  at,
  login,
  openTab,
  openWithTestData,
  punch,
  switchUser,
} from "./helpers";

/**
 * 2026-12-13 に足した3件（比例付与、36協定の月末の見込み、状況の一覧）を、実際の画面で通して確かめる
 * 時計を日本時間の決まった日時に合わせ、役割ごとにログインして操作する
 */

test(
  "比例付与 人事が週3日の勤務形態を作り、半年前に入った人を登録すると、管理簿に比例付与の5日が出る（AC-E18 AC-E19）",
  { tag: ["@UC-04", "@UC-05", "@P-02"] },
  async ({ page }) => {
    await at(page, "2026-12-01T09:00");
    await openWithTestData(page);
    await login(page, "E002");

    await test.step("週3日、1日6時間の勤務形態を作る", async () => {
      await openTab(page, "勤務形態");
      await page.getByRole("button", { name: "新しい勤務形態を足す" }).click();
      await page.getByLabel("勤務形態の番号").fill("W90");
      await page.getByLabel("勤務形態の名前").fill("週3日のパート");
      await page.getByLabel("種類").selectOption({ label: "固定時間" });
      await page.getByLabel("1日の所定労働時間（分）").fill("360");
      await page.getByLabel("週の所定労働日数").fill("3");
      await page.getByLabel("始業（無ければ空）").fill("09:00");
      await page.getByLabel("終業（無ければ空）").fill("16:00");
      await page.getByLabel("休憩（分）").fill("60");
      await page.getByRole("button", { name: "勤務形態を保存する" }).click();
      await expect(
        page
          .getByRole("table", { name: "勤務形態の一覧" })
          .getByRole("row")
          .filter({ hasText: "W90" }),
      ).toContainText("週3日");
    });

    await test.step("2026年6月1日に入った人を、その勤務形態で登録する", async () => {
      await openTab(page, "従業員");
      await page
        .getByRole("button", { name: "新しい従業員を登録する" })
        .click();
      await page.getByLabel("従業員の番号").fill("E012");
      await page.getByLabel("従業員の氏名").fill("試験 短時間");
      await page.getByLabel("所属").fill("店舗");
      await page.getByLabel("直属の上長").selectOption("E008");
      await page.getByLabel("最初の勤務形態").selectOption("W90");
      await page.getByLabel("入社日").fill("2026-06-01");
      await page.getByRole("button", { name: "保存する" }).click();
      await expect(
        page
          .getByRole("table", { name: "従業員の一覧" })
          .getByRole("row")
          .filter({ hasText: "試験 短時間" }),
      ).toBeVisible();
    });

    await test.step("管理簿に、基準日2026-12-01の比例付与5日が出る", async () => {
      await openTab(page, /^休暇$/);
      const row = page
        .getByRole("table", { name: "年次有給休暇の管理簿" })
        .getByRole("row")
        .filter({ hasText: "E012" });
      await expect(row).toContainText("2026-12-01");
      await expect(row).toContainText("5日（比例付与）");
    });
  },
);

test(
  "36協定の月末の見込みと状況の一覧 月の初めに長く働いた人に予告が出て、人事と経営者の状況の一覧に載る（AC-F15 AC-M01 AC-M02）",
  { tag: ["@UC-02", "@UC-07", "@P-01", "@P-03"] },
  async ({ page }) => {
    test.setTimeout(120_000);
    await at(page, "2026-12-01T08:30");
    await openWithTestData(page);
    await login(page, "E010");

    await test.step("12月1日から4日まで、9時から22時まで休憩1時間で働く（1日4時間の法定外）", async () => {
      for (const date of [
        "2026-12-01",
        "2026-12-02",
        "2026-12-03",
        "2026-12-04",
      ]) {
        await punch(page, `${date}T09:00`, "出勤");
        await punch(page, `${date}T12:00`, "休憩の開始");
        await punch(page, `${date}T13:00`, "休憩の終了");
        await punch(page, `${date}T22:00`, "退勤");
      }
    });

    await test.step("7日に本人のお知らせに、月末の見込みの予告が出る（AC-F15）", async () => {
      await at(page, "2026-12-07T09:00");
      await switchUser(page, "E010");
      await expect(
        page.getByRole("region", { name: "お知らせ" }),
      ).toContainText(
        "月末に80時間になる見込みで、月45時間の上限を超えそうです。",
      );
      await expect(
        page.getByRole("navigation").getByRole("button", { name: "状況" }),
      ).toHaveCount(0);
    });

    await test.step("人事の36協定のタブに、月末の見込みが出る（AC-F15）", async () => {
      await switchUser(page, "E002");
      await openTab(page, "36協定");
      await expect(
        page
          .getByRole("table", { name: "2026-12の時間外と休日労働" })
          .getByRole("row")
          .filter({ hasText: "E010" }),
      ).toContainText("80:00");
    });

    await test.step("人事の状況の一覧で、36協定の予告に載る（AC-M01）", async () => {
      await openTab(page, "状況");
      await page
        .getByRole("button", { name: "気をつけること", exact: true })
        .click();
      const row = page
        .getByRole("table", {
          name: /^2026-12の、全員（\d+人）の気をつけること$/,
        })
        .getByRole("row")
        .filter({ hasText: "36協定の予告" });
      await expect(row).toContainText("加藤 恵（E010）");
      await page.getByRole("button", { name: "締め", exact: true }).click();
      await expect(
        page.getByRole("table", {
          name: /^2026-12の、全員（\d+人）の締めの段階$/,
        }),
      ).toBeVisible();
      await page.getByRole("button", { name: "所属ごと", exact: true }).click();
      await expect(
        page
          .getByRole("table", {
            name: /^2026-12の、全員（\d+人）の所属ごとの時間$/,
          })
          .getByRole("row")
          .filter({ hasText: "経営" }),
      ).toBeVisible();
    });

    await test.step("経営者にも載り、E010 の上長でない E008 には出ない（AC-M01 AC-M02）", async () => {
      await switchUser(page, "E001");
      await openTab(page, "状況");
      await page
        .getByRole("button", { name: "気をつけること", exact: true })
        .click();
      await expect(
        page
          .getByRole("table", {
            name: /^2026-12の、全員（\d+人）の気をつけること$/,
          })
          .getByRole("row")
          .filter({ hasText: "36協定の予告" }),
      ).toContainText("加藤 恵（E010）");

      await switchUser(page, "E008");
      await openTab(page, "状況");
      await page
        .getByRole("button", { name: "気をつけること", exact: true })
        .click();
      const items = page.getByRole("table", {
        name: /^2026-12の、あなたが承認する人（\d+人）の気をつけること$/,
      });
      await expect(items).toBeVisible();
      await expect(items).not.toContainText("E010");
    });
  },
);

test(
  "監査ログ 検索の条件のすぐ下に結果が出て、書き換えの確かめは開いて使う（AC-K94）",
  { tag: ["@UC-14", "@P-07"] },
  async ({ page }) => {
    await at(page, "2026-12-18T09:00");
    await openWithTestData(page);
    await login(page, "E010");
    await openTab(page, "監査ログ");
    const conditions = await page
      .getByRole("group", { name: "検索の条件" })
      .boundingBox();
    const table = await page
      .getByRole("table", { name: "監査ログの検索の結果" })
      .boundingBox();
    // 条件の枠の下の端から表の上の端まで。間に入るのは、たたんだ1行、件数、書き出しのボタンだけ
    const gap =
      (table?.y ?? Infinity) -
      ((conditions?.y ?? 0) + (conditions?.height ?? 0));
    expect(gap).toBeLessThan(200);

    await page.getByText("書き換えの確かめ", { exact: true }).click();
    await page
      .getByRole("button", { name: "監査ログの書き換えを確かめる" })
      .click();
    await expect(
      page.getByText(/件を確かめました。書き換えと削除の跡はありません。/),
    ).toBeVisible();
  },
);

test(
  "勤務先ごとの時間 出勤の打刻に勤務先を入れると、人事の状況の一覧に勤務先ごとの時間が出る（AC-M06）",
  { tag: ["@UC-02", "@P-02"] },
  async ({ page }) => {
    await at(page, "2026-12-26T09:00");
    await openWithTestData(page);
    await login(page, "E011");
    await page.getByLabel("場所の名前（任意）").fill("渋谷店");
    await punch(page, "2026-12-26T09:00", "出勤");
    await punch(page, "2026-12-26T18:00", "退勤");
    await switchUser(page, "E002");
    await openTab(page, "状況");
    await page.getByRole("button", { name: "所属ごと", exact: true }).click();
    const table = page.getByRole("table", { name: /勤務先ごとの時間/ });
    await expect(table.getByRole("row", { name: /渋谷店/ })).toContainText(
      "1日",
    );
  },
);

test(
  "休暇の画面から申請へ 残りを見た従業員が、そのまま休暇を申請できる（AC-K92）",
  { tag: ["@UC-09", "@P-04"] },
  async ({ page }) => {
    await at(page, "2026-12-18T09:00");
    await openWithTestData(page);
    await login(page, "E004");
    await openTab(page, "休暇");
    await page.getByRole("button", { name: "休暇を申請する" }).click();
    await expect(page.getByLabel("申請の種類")).toHaveValue("leave");
    await page.getByLabel("対象の日").fill("2026-12-25");
    await page.getByRole("button", { name: "申請する", exact: true }).click();
    await expect(
      page.getByRole("listitem").filter({ hasText: "2026-12-25 休暇" }),
    ).toContainText("承認待ち");
  },
);

test(
  "名前から勤務表へ 上長が状況の一覧と承認から、その人のその月の勤務表を開き、元の画面の同じ所へ戻る（AC-K91）",
  { tag: ["@UC-06", "@UC-07", "@P-03"] },
  async ({ page }) => {
    await at(page, "2026-12-18T18:30");
    await openWithTestData(page);
    await login(page, "E003");
    // 開いている間は元の画面も隠れて残るので、勤務表の中だけを見る
    const timesheet = page.getByRole("region", { name: "勤務表" });
    const person = timesheet.getByLabel("対象の人");
    const month = timesheet.getByLabel("月", { exact: true });

    await test.step("状況の気をつけることで名前を押すと、その人の勤務表が開き、戻ると押した名前に戻る", async () => {
      await openTab(page, "状況");
      await page
        .getByRole("button", { name: "気をつけること", exact: true })
        .click();
      const name = page
        .getByRole("table", { name: /の気をつけること$/ })
        .getByRole("button", { name: "田中 翔太（E004）" })
        .first();
      await name.click();
      await expect(person).toHaveValue("E004");
      await expect(month).toHaveValue("2026-12");
      await page.getByRole("button", { name: "状況に戻る" }).click();
      await expect(name).toBeFocused();
      await expect(name).toBeInViewport();
    });

    await test.step("承認の月の確定で「勤務表を見る」を押すと、確定した月が開き、承認に戻れる", async () => {
      await openTab(page, /^承認/);
      await page
        .getByRole("button", { name: "伊藤 大輔の2026-11の勤務表を見る" })
        .click();
      await expect(person).toHaveValue("E005");
      await expect(month).toHaveValue("2026-11");
      await page.getByRole("button", { name: "承認に戻る" }).click();
      await expect(
        page.getByRole("button", { name: "月の確定を承認する" }),
      ).toBeVisible();
    });
  },
);

test(
  "会社のルールを短く AC-I09 変更の理由と承認の欄はたたまれ、AC-K100 行ごとの「外す」のボタンは上下に離れている",
  { tag: ["@UC-05", "@P-02"] },
  async ({ page }) => {
    await openWithTestData(page);
    await login(page, "E002");
    await openTab(page, "会社のルール");
    // 理由と承認の欄は、設定ごとに1行だけ出て、押すと開く
    const notes = page.locator("summary", { hasText: "の変更の理由と承認" });
    expect(await notes.count()).toBeGreaterThanOrEqual(7);
    const reason = page.getByLabel("休日の変更の理由", { exact: true });
    await expect(reason).toBeHidden();
    await notes.filter({ hasText: "休日の変更" }).click();
    await reason.fill("会社の創立記念日を足す");
    await notes.filter({ hasText: "休日の変更" }).click();
    await expect(reason).toBeHidden();
    await expect(notes.filter({ hasText: "休日の変更" })).toContainText(
      "記入あり",
    );
    for (const [view, name] of [
      ["休日", /年の休日$/],
      ["休暇の種類", "休暇の種類"],
    ] as const) {
      await page
        .getByRole("group", { name: "会社のルールの切り替え" })
        .getByRole("button", { name: view, exact: true })
        .click();
      const boxes = await page
        .getByRole("list", { name })
        .getByRole("button", { name: /外す$/ })
        .evaluateAll((buttons) =>
          buttons.map((button) => {
            const { top, bottom, left, right } = button.getBoundingClientRect();
            return { top, bottom, left, right };
          }),
        );
      expect(boxes.length).toBeGreaterThan(1);
      // 休日は月ごとに横にも並ぶので、上下か左右のどちらかで離れていればよい
      const gaps = boxes.flatMap((a, i) =>
        boxes
          .slice(i + 1)
          .map((b) =>
            Math.max(
              b.top - a.bottom,
              a.top - b.bottom,
              b.left - a.right,
              a.left - b.right,
            ),
          ),
      );
      expect(Math.min(...gaps), String(name)).toBeGreaterThanOrEqual(7.5);
    }
  },
);
