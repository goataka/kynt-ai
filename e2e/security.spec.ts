import { expect, test, type Page } from "@playwright/test";
import { login, openWithTestData } from "./helpers";

/** CSP に止められた読み込みや実行を、ページの中で集める */
async function watchCspViolations(page: Page) {
  await page.addInitScript(() => {
    const found: string[] = [];
    (window as unknown as { cspViolations: string[] }).cspViolations = found;
    document.addEventListener("securitypolicyviolation", (event) => {
      found.push(`${event.violatedDirective} ${event.blockedURI}`);
    });
  });
}

async function cspViolations(page: Page) {
  return page.evaluate(
    () => (window as unknown as { cspViolations: string[] }).cspViolations,
  );
}

test.describe("画面のセキュリティの設定", () => {
  test("SEC-07 画面に CSP があり、主な操作で CSP に止められるものが無い", async ({
    page,
  }) => {
    await watchCspViolations(page);
    await openWithTestData(page);
    await expect(
      page.locator('meta[http-equiv="Content-Security-Policy"]'),
    ).toHaveAttribute("content", /default-src 'none'/);
    await expect(page.locator('meta[name="referrer"]')).toHaveAttribute(
      "content",
      "no-referrer",
    );

    await login(page, "E001");
    const tabs = page.getByRole("navigation").getByRole("button");
    const count = await tabs.count();
    for (let i = 0; i < count; i += 1) {
      await tabs.nth(i).click();
    }
    expect(await cspViolations(page)).toEqual([]);
  });

  test("SEC-07 紹介ページに CSP があり、CSP に止められるものが無い", async ({
    page,
  }) => {
    await watchCspViolations(page);
    await page.goto("./about/");
    await expect(
      page.locator('meta[http-equiv="Content-Security-Policy"]'),
    ).toHaveAttribute("content", /default-src 'none'/);
    expect(await cspViolations(page)).toEqual([]);
  });
});
