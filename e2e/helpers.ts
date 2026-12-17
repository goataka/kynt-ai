import { expect, type Page } from "@playwright/test";

/** 試しのデータの全員のパスワード。架空の会社のもので、本物の情報ではない */
export const testPassword = "kynt-demo";

/**
 * 試しのデータの「今日」。試しのデータは 2026年12月の決まった日付で作ってあり、
 * 本当の日付が進むと、打刻漏れの知らせや月の変わり目で画面が変わるため、時計をここに合わせる
 */
export const testDataNow = "2026-12-15T10:00:00+09:00";

/** at で時計を合わせたページ。page.clock は合わせたかどうかを教えないので、ここで覚える */
const clockSet = new WeakSet<Page>();

/** 何も保存されていない状態で開き、試しのデータを読み込む。時計は試しのデータの「今日」から進む */
export async function openWithTestData(page: Page) {
  // テストが先に at で時計を合わせている時は、その時計のままにする
  if (!clockSet.has(page)) {
    await page.clock.install({ time: new Date(testDataNow) });
  }
  await page.goto("./app/");
  await page.getByRole("button", { name: "試しのデータを読み込む" }).click();
  // ログインの欄は読み込みの前から出ているので、「はじめに」が消えるのを待つ
  await expect(page.getByRole("heading", { name: "はじめに" })).toBeHidden();
}

export async function login(page: Page, id: string, password = testPassword) {
  await page.getByLabel("従業員番号", { exact: true }).fill(id);
  await page.getByLabel("パスワード", { exact: true }).fill(password);
  await page.getByRole("button", { name: "ログイン" }).click();
  const loggedIn = page.getByRole("button", { name: "ログアウト" });
  const failed = page.getByRole("alert");
  await expect(loggedIn.or(failed)).toBeVisible();
  // 失敗した時は、画面に出た理由をそのまま示す
  expect(await failed.allTextContents()).toEqual([]);
  await expect(loggedIn).toBeVisible();
}

export async function switchUser(
  page: Page,
  id: string,
  password = testPassword,
) {
  await page.getByRole("button", { name: "ログアウト" }).click();
  await login(page, id, password);
}

export async function openTab(page: Page, name: string | RegExp) {
  await page.getByRole("navigation").getByRole("button", { name }).click();
}

/** 画面の時計を日本時間の日時に合わせる（例 "2026-12-01T09:00"）。時計はこれで合わせ、page.clock を直に使わない */
export async function at(page: Page, dateTime: string) {
  clockSet.add(page);
  await page.clock.setFixedTime(new Date(`${dateTime}:00+09:00`));
}

/** 時計を合わせて打刻し、今日の打刻に出るのを待つ */
export async function punch(page: Page, dateTime: string, kind: string) {
  await at(page, dateTime);
  await page.getByRole("button", { name: kind, exact: true }).click();
  await expect(
    page.getByRole("list", { name: "今日の打刻" }).getByText(kind),
  ).toBeVisible();
}

/**
 * 撮った画像を、CI のログにも文字（base64）で出す。CI の外では何もしない
 * 成果物を取り出せない所からでも、ログから画像に戻せるようにする。比べるだけなら小さな JPEG、紹介ページに載せる画像は PNG にする
 * 1行を短く区切り、「VISUAL 名前 番号 文字」の形にする。戻し方は docs/design/visual-guidelines.md
 */
export async function logScreenshot(
  page: Page,
  name: string,
  type: "jpeg" | "png",
) {
  if (!process.env.CI) return;
  const image = await page.screenshot(
    type === "jpeg" ? { type, quality: 70, scale: "css" } : { type },
  );
  const data = image.toString("base64");
  const size = 4000;
  for (let i = 0; i * size < data.length; i += 1) {
    console.log(`VISUAL ${name} ${i} ${data.slice(i * size, (i + 1) * size)}`);
  }
}
