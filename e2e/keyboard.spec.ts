import { expect, test, type Locator, type Page } from "@playwright/test";
import { at, testPassword, confirmMonthProceed } from "./helpers";

/** 確定、承認、締めの前の知らせ（AC-G12）が出ていたら、位置が移った進めるボタンをキーで押す */
async function passCloseWarningByKeyboard(
  page: Page,
  proceed: string | RegExp,
) {
  const button = page.getByRole("button", { name: proceed });
  if (!(await button.isVisible())) return;
  // 要確認の日を残したまま承認や締めで進める時は、理由の欄に移るので、書いてからボタンへ移る（AC-G19）
  const reason = page.getByLabel("直さないまま進める理由（必須）");
  if (await reason.isVisible()) {
    await expect(reason).toBeFocused();
    await page.keyboard.type("要確認の日は別に確かめた");
    await page.keyboard.press("Tab");
  }
  await expect(button).toBeFocused();
  await page.keyboard.press("Enter");
}

/**
 * キーボードだけで主な流れができるかの確認（要件 K-10、受け入れ基準 AC-K13、リリース計画 Q-04）
 * マウスを使わず、Tab で移り、Enter か Space で押す。選ぶ欄は矢印キー、文字と時刻は打って入れる
 * ログイン、出勤と退勤の打刻、打刻修正の申請、上長の承認、月の締め、ログアウトまでを通す
 * 移った先ごとに、フォーカスの位置が枠（outline）で見えることも確かめる
 * 利用者：マウスを使わず、キーボードや読み上げで使う人。弱視で画面を拡大して使う人
 */

const employee = { id: "E007", name: "山本 さくら" };
const manager = "E003";
const hr = "E002";
const day = "2026-12-28";

/** 今フォーカスのある所の短い説明。たどった順を、失敗した時に示す */
async function focusedLabel(page: Page) {
  return page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body) return "(なし)";
    const name =
      el.getAttribute("aria-label") ??
      (el as HTMLElement).innerText?.trim().slice(0, 30) ??
      "";
    return `${el.tagName.toLowerCase()}:${name}`;
  });
}

/**
 * Tab を押して、目当ての所に移る。目当てが今の位置より前にある時は Shift+Tab で戻る
 * 最大の回数まで押しても移れなければ、たどった順を添えて失敗にする
 */
async function tabTo(target: Locator, { max = 200 } = {}) {
  const page = target.page();
  // 打刻の直後は、続けて押さないようボタンが少しの間だけ押せない。その間に Tab で回り切ると、移れないと誤る
  await expect(target).toBeEnabled();
  const back = await target.evaluate((el) => {
    const active = document.activeElement;
    if (!active || active === document.body) return false;
    return (
      (el.compareDocumentPosition(active) &
        Node.DOCUMENT_POSITION_FOLLOWING) !==
      0
    );
  });
  const visited: string[] = [];
  for (let i = 0; i < max; i += 1) {
    if (await target.evaluate((el) => el === document.activeElement)) break;
    await page.keyboard.press(back ? "Shift+Tab" : "Tab");
    visited.push(await focusedLabel(page));
  }
  expect(
    await target.evaluate((el) => el === document.activeElement),
    `たどった順：${visited.join(" → ")}`,
  ).toBe(true);
  await expectFocusVisible(target);
}

/** フォーカスのある所に、見える枠が付いている。WCAG 2.4.7 */
async function expectFocusVisible(target: Locator) {
  const style = await target.evaluate((el) => {
    const computed = getComputedStyle(el);
    return {
      focusVisible: el.matches(":focus-visible"),
      outlineStyle: computed.outlineStyle,
      outlineWidth: parseFloat(computed.outlineWidth),
    };
  });
  expect(style.focusVisible).toBe(true);
  expect(style.outlineStyle).not.toBe("none");
  expect(style.outlineWidth).toBeGreaterThanOrEqual(2);
}

/** 選ぶ欄で、矢印キーを押して目当ての選択肢にする */
async function chooseByArrow(select: Locator, label: string) {
  const page = select.page();
  for (let i = 0; i < 20; i += 1) {
    const current = await select.evaluate(
      (el) => (el as HTMLSelectElement).selectedOptions[0]?.textContent ?? "",
    );
    if (current.includes(label)) return;
    await page.keyboard.press("ArrowDown");
  }
  throw new Error(`「${label}」を選べなかった`);
}

async function loginByKeyboard(page: Page, id: string) {
  await tabTo(page.getByRole("textbox", { name: "従業員番号" }));
  await page.keyboard.type(id);
  await tabTo(page.getByLabel("パスワード", { exact: true }));
  await page.keyboard.type(testPassword);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "ログアウト" })).toBeVisible();
}

async function logoutByKeyboard(page: Page) {
  // ログアウトは画面の上の方にあるので、Shift+Tab で戻る
  await tabTo(page.getByRole("button", { name: "ログアウト" }));
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("heading", { name: "ログイン", exact: true }),
  ).toBeVisible();
}

async function openTabByKeyboard(page: Page, name: string | RegExp) {
  const tab = page.getByRole("navigation").getByRole("button", { name });
  await tabTo(tab);
  await page.keyboard.press("Enter");
  await expect(tab).toHaveAttribute("aria-pressed", "true");
  // 押すと、中の画面の見出しへ移る（AC-K09）
  await expect(page.getByRole("heading", { level: 2 }).first()).toBeFocused();
}

async function punchByKeyboard(page: Page, kind: string, key: string) {
  await tabTo(page.getByRole("button", { name: kind, exact: true }));
  await page.keyboard.press(key);
  await expect(
    page.getByRole("list", { name: "今日の打刻" }).getByText(kind),
  ).toBeVisible();
  // 押したボタンは押せなくなるので、位置は今日の打刻の見出しへ移り、続きを Tab で進める
  const todays = page.getByRole("heading", { name: "今日の打刻", exact: true });
  await expect(todays).toBeFocused();
  // キーボードで押した時は、移った先が見える所まで画面を送る（D-097）
  await expect(todays).toBeInViewport();
}

test("キーボードだけで、ログインから打刻、打刻修正の申請と承認、月の締め、ログアウトまでできる（AC-K13 K-10 AC-K09 AC-K31 AC-K32）", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await at(page, `${day}T08:50`);
  await page.goto("./app/");

  await test.step("試しのデータを読み込み、従業員がログインする", async () => {
    await tabTo(page.getByRole("button", { name: "試しのデータを読み込む" }));
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "はじめに" })).toBeHidden();
    await loginByKeyboard(page, employee.id);
  });

  await test.step("出勤と退勤を打刻する", async () => {
    await at(page, `${day}T09:00`);
    await punchByKeyboard(page, "出勤", "Enter");
    await at(page, `${day}T18:00`);
    await punchByKeyboard(page, "退勤", "Space");
  });

  await test.step("退勤の時刻を直す打刻修正を申請する", async () => {
    // 直した時刻（18:30）より後に申請する
    await at(page, `${day}T19:00`);
    await openTabByKeyboard(page, "申請");
    const kind = page.getByLabel("申請の種類");
    await tabTo(kind);
    await chooseByArrow(kind, "打刻修正");
    const punchKind = page.getByLabel("打刻の種類");
    await tabTo(punchKind);
    await chooseByArrow(punchKind, "退勤");
    await tabTo(page.getByLabel("時刻"));
    await page.keyboard.type("1830");
    await expect(page.getByLabel("時刻")).toHaveValue("18:30");
    const replaces = page.getByLabel("置き換える打刻");
    await tabTo(replaces);
    await chooseByArrow(replaces, "18:00 退勤");
    await tabTo(page.getByLabel(/^理由/));
    await page.keyboard.type("退勤の打刻が早すぎた");
    await tabTo(page.getByRole("button", { name: "申請する", exact: true }));
    await page.keyboard.press("Enter");
    const accepted = page.getByRole("status");
    const refused = page.getByRole("alert");
    await expect(accepted.or(refused)).toBeVisible();
    // 断られた時は、画面に出た理由をそのまま示す
    expect(await refused.allTextContents()).toEqual([]);
    await expect(accepted).toHaveText("申請しました。");
    await logoutByKeyboard(page);
  });

  await test.step("上長が打刻修正を承認する", async () => {
    await loginByKeyboard(page, manager);
    await openTabByKeyboard(page, /^承認/);
    const request = page
      .getByRole("list", { name: "承認待ちの申請" })
      .getByRole("listitem")
      .filter({ hasText: employee.name })
      .filter({ hasText: "打刻修正" });
    await tabTo(request.getByRole("button", { name: "承認する" }));
    await page.keyboard.press("Enter");
    // 確かめの段では「承認を確定する」に移るので、もう一度 Enter で確定する
    await page.keyboard.press("Enter");
    // 済んだことを知らせる欄は、申請の分と月の確定の分の2つがある
    await expect(page.getByRole("status").first()).toHaveText("承認しました。");
    await logoutByKeyboard(page);
  });

  await test.step("本人が月の勤務表を確定し、上長が承認し、人事が締める（AC-G01）", async () => {
    await loginByKeyboard(page, employee.id);
    await openTabByKeyboard(page, "勤務表");
    await tabTo(page.getByRole("button", { name: "この月の勤務表を確定する" }));
    await page.keyboard.press("Space");
    await passCloseWarningByKeyboard(page, confirmMonthProceed);
    await expect(page.getByText("締めの状態：本人が確定")).toBeVisible();
    // 押したボタンは消えるので、位置は勤務表の見出しへ戻り、済んだことが読み上げに届く（AC-K31 AC-K32）
    await expect(
      page.getByRole("heading", { level: 2, name: "勤務表" }),
    ).toBeFocused();
    await expect(page.getByRole("status")).toContainText(
      "の勤務表を確定しました。",
    );
    await logoutByKeyboard(page);

    await loginByKeyboard(page, manager);
    await openTabByKeyboard(page, /^承認/);
    await tabTo(
      page
        .getByRole("list", { name: "承認待ちの月の確定" })
        .getByRole("listitem")
        .filter({ hasText: employee.name })
        .getByRole("button", { name: "月の確定を承認する" }),
    );
    await page.keyboard.press("Enter");
    await passCloseWarningByKeyboard(page, "このまま承認する");
    await expect(
      page
        .getByRole("list", { name: "承認待ちの月の確定" })
        .getByRole("listitem")
        .filter({ hasText: employee.name }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("heading", { level: 2, name: "承認" }),
    ).toBeFocused();
    await logoutByKeyboard(page);

    await loginByKeyboard(page, hr);
    await openTabByKeyboard(page, "締めと出力");
    await tabTo(page.getByRole("button", { name: `${employee.id}を締める` }), {
      max: 300,
    });
    await page.keyboard.press("Enter");
    await passCloseWarningByKeyboard(page, "このまま締める");
    await expect(
      page.getByRole("button", { name: `${employee.id}の締めを解除する` }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { level: 2, name: "締めと出力" }),
    ).toBeFocused();
    await expect(page.getByRole("status")).toContainText(`${employee.id}の`);
  });

  await test.step("ログアウトする", async () => {
    await logoutByKeyboard(page);
  });
});
