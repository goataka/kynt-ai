import { expect, type Page } from "@playwright/test";

/** 試しのデータの全員のパスワード。架空の会社のもので、本物の情報ではない */
export const testPassword = "kynt-demo";

/** 何も保存されていない状態で開き、試しのデータを読み込む */
export async function openWithTestData(page: Page) {
  await page.goto("./");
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
