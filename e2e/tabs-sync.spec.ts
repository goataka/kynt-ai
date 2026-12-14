import { expect, test } from "@playwright/test";
import { at, login, openWithTestData } from "./helpers";

// 監視（monitor.yml）が公開中の画面に流す smoke とは分ける。公開の前の版にない動きを、監視で確かめないため
test("AC-K21 同じブラウザのほかのタブで打刻すると、開いているタブの今日の打刻にも出る", async ({
  context,
}) => {
  const first = await context.newPage();
  const second = await context.newPage();
  await at(first, "2027-01-05T09:00");
  await at(second, "2027-01-05T09:00");
  await openWithTestData(first);
  await login(first, "E010");
  // ログインはタブごと。データはブラウザで共有するので、2つ目のタブは読み込まずにログインする
  await second.goto("./app/");
  await login(second, "E010");

  await second.getByRole("button", { name: "出勤", exact: true }).click();
  await expect(
    second.getByRole("list", { name: "今日の打刻" }).getByText("出勤"),
  ).toBeVisible();

  await expect(
    first.getByRole("list", { name: "今日の打刻" }).getByText("出勤"),
  ).toBeVisible();
});
