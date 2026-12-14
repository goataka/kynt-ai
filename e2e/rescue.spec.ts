import { expect, test } from "@playwright/test";

// 監視（monitor.yml）が公開中の画面に流す smoke とは分ける。公開の前の版にない画面を、監視で確かめないため
test.describe("画面を出せない時", () => {
  test("AC-K20 保存したデータが壊れていても、真っ白にせず、書き出しと不具合の報告への道を出す", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      if (!sessionStorage.getItem("e2e-broken")) {
        sessionStorage.setItem("e2e-broken", "1");
        localStorage.setItem("kynt-ai:v3:employees", "{壊れた");
      }
    });
    await page.goto("./app/");
    const alert = page.getByRole("alert");
    await expect(alert).toContainText("画面を出せませんでした");
    await expect(
      alert.getByRole("button", { name: "保存したデータを書き出す" }),
    ).toBeVisible();
    await expect(
      alert.getByRole("link", { name: "不具合の報告" }),
    ).toBeVisible();
  });
});
