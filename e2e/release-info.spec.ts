import { expect, test } from "@playwright/test";
import { login, openWithTestData, switchUser } from "./helpers";

/**
 * リリース情報のページの「試すなら」に書いた従業員番号でログインすると、
 * 書いたタブが本当に出るかを確かめる。画面のタブの名前や見える人が変わって、
 * ページの案内が古くなったら、ここが落ちる
 * 時計は、試しのデータの2026年12月に合わせる
 */

type TryStep = Readonly<{ account: string; tab: string; text: string }>;

/** 「E002 か E003 の「36協定」のタブ」のような文から、番号とタブの組を取り出す */
function stepsOf(text: string): TryStep[] {
  return text.split("、").flatMap((part) => {
    const accounts = [...part.matchAll(/E\d{3}/g)].map((m) => m[0]);
    const tabs = [...part.matchAll(/「([^」]+)」/g)].map((m) => m[1] ?? "");
    return accounts.flatMap((account) =>
      tabs.map((tab) => ({ account, tab, text })),
    );
  });
}

test("リリース情報の「試すなら」の番号でログインすると、書いたタブが出る", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto("./about/releases/");
  const texts = await page.locator(".release-try").allInnerTexts();
  const steps = texts.flatMap((text) =>
    stepsOf(text.replace(/\s+/g, " ").trim()),
  );
  // 番号とタブを書いた機能が、少なくとも半分はある
  expect(steps.length).toBeGreaterThan(texts.length / 2);

  await page.clock.setFixedTime(new Date("2026-12-18T10:00:00+09:00"));
  await openWithTestData(page);
  const accounts = [...new Set(steps.map((step) => step.account))];
  for (const [index, account] of accounts.entries()) {
    if (index === 0) await login(page, account);
    else await switchUser(page, account);
    for (const step of steps.filter((s) => s.account === account)) {
      await expect(
        page.getByRole("navigation").getByRole("button", {
          name: new RegExp(`^${step.tab}(（\\d+件）)?$`),
        }),
        `${step.text}（${account} に「${step.tab}」のタブが無い）`,
      ).toBeVisible();
    }
  }
});
