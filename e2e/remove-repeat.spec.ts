import { expect, test, type Page } from "@playwright/test";
import { login, openTab, openWithTestData } from "./helpers";
import { pressRepeatedly, sizes, wide, type Scene } from "./press-repeatedly";

/*
 * 守る条件（不具合 D-091、新-93、AC-K106）
 * 1. 自分の申請の「取り消す」と、会社の休日と休暇の種類の「外す」は、同じ所を何度続けて押しても、確かめた1件だけが変わる
 * 2. 画面の幅と高さ（送れない時も）、押す所、行の位置（初め、途中、終わり）、ほかの確かめの欄が開いているかによらない
 * 3. 確かめを開くボタンと「やめる」を続けて押しても、変わらない
 * 4. キーボードの Enter を続けて押しても、変わるのは確かめた1件だけ
 */

const days = ["2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18"];
const typeNames = ["リフレッシュ休暇", "ボランティア休暇", "夏季休暇"];

/** 自分の申請の段階と、会社の休日と、休暇の種類 */
const statesOf = (page: Page) =>
  page.evaluate(() => {
    const read = (name: string) =>
      Object.keys(localStorage)
        .filter((key) => key.endsWith(name))
        .map((key) => JSON.parse(localStorage.getItem(key)!));
    const settings = read("settings").flat();
    return Object.fromEntries([
      ...read("requests")
        .flat()
        .map((r) => [`${r.applicantId} ${r.targetDate} ${r.kind}`, r.status]),
      ...settings.flatMap((s) => s.calendar.holidays).map((d) => [d, "休日"]),
      ...settings.flatMap((s) => s.leaveTypes).map((t) => [t.name, "種類"]),
    ]) as Record<string, string>;
  });

const myRequests = (page: Page) =>
  page.getByRole("list", { name: "自分の申請" }).getByRole("listitem");
const requestOf = (page: Page, day: string) =>
  myRequests(page).filter({ hasText: day });

async function prepareRequests(page: Page) {
  await openWithTestData(page);
  await login(page, "E004");
  await openTab(page, "申請");
  for (const day of days) {
    await page.getByLabel("対象の日").first().fill(day);
    await page.getByLabel("時間", { exact: true }).fill("1");
    await page.getByLabel("理由", { exact: true }).fill("締めの準備");
    await page.getByRole("button", { name: "申請する", exact: true }).click();
    await expect(requestOf(page, day)).toHaveCount(1);
  }
}
async function openRequests(page: Page) {
  await openTab(page, "申請");
  await expect(requestOf(page, days[0]!)).toBeVisible();
}
const askWithdraw = (page: Page, day: string) =>
  requestOf(page, day).getByRole("button", { name: "取り消す" });
const withdrawScene =
  (day: string) =>
  async (page: Page): Promise<Scene> => {
    // 先に別の申請の確かめを開いておく
    await askWithdraw(page, day === days[0] ? days[1]! : days[0]!).click();
    await askWithdraw(page, day).click();
    return {
      button: page.getByRole("button", { name: "取り消しを確定する" }),
      changed: [`E004 ${day} overtime`],
    };
  };

const showView = (page: Page, name: string) =>
  page
    .getByRole("group", { name: "会社のルールの切り替え" })
    .getByRole("button", { name, exact: true })
    .click();
async function prepareCompany(page: Page) {
  await openWithTestData(page);
  await login(page, "E002");
  await openTab(page, "会社のルール");
  await showView(page, "休暇の種類");
  for (const name of typeNames) {
    await page.getByLabel("足す休暇の名前（必須）").fill(name);
    await page.getByRole("button", { name: "休暇の種類を足す" }).click();
  }
}
async function openHolidays(page: Page) {
  await openTab(page, "会社のルール");
  await showView(page, "休日");
  await expect(removeButton(page, "2026-12-29")).toBeVisible();
}
async function openLeaveTypes(page: Page) {
  await openTab(page, "会社のルール");
  await showView(page, "休暇の種類");
  await expect(removeButton(page, typeNames[0]!)).toBeVisible();
}
const removeButton = (page: Page, name: string) =>
  page.getByRole("button", { name: `${name}を外す`, exact: true });
const removeScene =
  (name: string, other: string) =>
  async (page: Page): Promise<Scene> => {
    await removeButton(page, other).click();
    await removeButton(page, name).click();
    return {
      button: page.getByRole("button", { name: "外すのを確定する" }),
      changed: [name],
    };
  };

/** ふつうの大きさと、ページがすべて画面に収まって送れない大きさ */
const screens = [...sizes, [1280, 4000]] as const;

const scenes: Readonly<
  Record<
    string,
    Readonly<{
      prepare: (page: Page) => Promise<void>;
      open: (page: Page) => Promise<void>;
      scene: (page: Page) => Promise<Scene>;
    }>
  >
> = {
  ...Object.fromEntries(
    [days[0]!, days[2]!, days[3]!].map((day) => [
      `${day}の申請を取り消す`,
      {
        prepare: prepareRequests,
        open: openRequests,
        scene: withdrawScene(day),
      },
    ]),
  ),
  申請の確かめを開くボタン: {
    prepare: prepareRequests,
    open: openRequests,
    scene: async (page) => {
      await askWithdraw(page, days[0]!).click();
      return { button: askWithdraw(page, days[1]!), changed: [] };
    },
  },
  申請の取り消しをやめる: {
    prepare: prepareRequests,
    open: openRequests,
    scene: async (page) => {
      await askWithdraw(page, days[1]!).click();
      return {
        button: page.getByRole("button", { name: "やめる" }),
        changed: [],
      };
    },
  },
  会社の休日を外す: {
    prepare: prepareCompany,
    open: openHolidays,
    scene: removeScene("2026-12-29", "2026-11-23"),
  },
  同じ月の初めの休日を外す: {
    prepare: prepareCompany,
    open: openHolidays,
    scene: removeScene("2026-12-29", "2026-12-30"),
  },
  休暇の種類を外す: {
    prepare: prepareCompany,
    open: openLeaveTypes,
    scene: removeScene(typeNames[0]!, typeNames[1]!),
  },
  休日の確かめを開くボタン: {
    prepare: prepareCompany,
    open: openHolidays,
    scene: async (page) => {
      await removeButton(page, "2026-11-23").click();
      return { button: removeButton(page, "2026-12-29"), changed: [] };
    },
  },
  休暇の種類を外すのをやめる: {
    prepare: prepareCompany,
    open: openLeaveTypes,
    scene: async (page) => {
      await removeButton(page, typeNames[1]!).click();
      return {
        button: page.getByRole("button", { name: "やめる" }),
        changed: [],
      };
    },
  },
};

test.describe("取り消すと外すを、同じ所で続けて押す", () => {
  test.describe.configure({ timeout: wide ? 900_000 : 60_000 });
  for (const [name, { prepare, open, scene }] of Object.entries(scenes))
    test(
      `AC-K106 続けて押しても、確かめた1件だけが変わる：${name}`,
      { tag: ["@UC-05", "@UC-10"] },
      async ({ page }) => {
        await prepare(page);
        await pressRepeatedly(page, statesOf, () => open(page), scene, screens);
      },
    );

  test(
    "AC-K106 キーボードで Enter を続けて押しても、取り消されるのは確かめた1件だけ",
    { tag: ["@UC-10"] },
    async ({ page }) => {
      await prepareRequests(page);
      const before = await statesOf(page);
      await askWithdraw(page, days[1]!).press("Enter");
      await expect(
        page.getByRole("button", { name: "取り消しを確定する" }),
      ).toBeFocused();
      for (let count = 0; count < 5; count += 1)
        await page.keyboard.press("Enter");
      expect(await statesOf(page)).toEqual({
        ...before,
        [`E004 ${days[1]} overtime`]: "withdrawn",
      });
    },
  );
});
