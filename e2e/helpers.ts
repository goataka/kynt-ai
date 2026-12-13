import { expect, type Page } from "@playwright/test";

/** 試しのデータの全員のパスワード。架空の会社のもので、本物の情報ではない */
export const testPassword = "kynt-demo";

/** 何も保存されていない状態で開き、試しのデータを読み込む */
export async function openWithTestData(page: Page) {
  await page.goto("./");
  await page.getByRole("button", { name: "試しのデータを読み込む" }).click();
  await expect(page.getByLabel("番号", { exact: true })).toBeVisible();
}

export async function login(page: Page, id: string, password = testPassword) {
  await page.getByLabel("番号", { exact: true }).fill(id);
  await page.getByLabel("パスワード", { exact: true }).fill(password);
  await page.getByRole("button", { name: "ログイン" }).click();
  await expect(page.getByRole("button", { name: "ログアウト" })).toBeVisible();
}

export async function switchUser(page: Page, id: string) {
  await page.getByRole("button", { name: "ログアウト" }).click();
  await login(page, id);
}

export async function openTab(page: Page, name: string | RegExp) {
  await page.getByRole("navigation").getByRole("button", { name }).click();
}
