import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { at, buttonNames, login, openWithTestData, eachView } from "./helpers";

/**
 * ログインした後の全てのタブの、使いやすさの自動の確認（リリース計画 Q-04）
 * 権限ごとに試しのデータでログインし、出るタブを順に開いて、WCAG 2.2 の A と AA に当たる項目（押す所の大きさを含む。QA-08）を axe で確かめる
 * コントラストは明るい配色と暗い配色の両方で見る
 * 利用者：キーボードや読み上げで使う人、弱視の人を含む、ログインして使う全ての人
 */
const users = [
  { id: "E001", role: "システム管理者" },
  { id: "E002", role: "人事・労務" },
  { id: "E003", role: "上長" },
  { id: "E004", role: "従業員" },
  { id: "E010", role: "監査" },
] as const;

type Found = Readonly<{
  tab: string;
  id: string;
  impact: string | null | undefined;
  help: string;
  targets: readonly string[];
}>;

async function violationsOn(page: Page, tab: string): Promise<Found[]> {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  return result.violations.map((violation) => ({
    tab,
    id: violation.id,
    impact: violation.impact,
    help: violation.help,
    targets: violation.nodes.map((node) => node.target.join(" ")),
  }));
}

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`ログインした後のタブの使いやすさ（${colorScheme === "light" ? "明るい" : "暗い"}配色）`, () => {
    test.use({ colorScheme });

    for (const user of users) {
      test(`${user.role}（${user.id}）で出る全てのタブに、WCAG 2.2 AA の自動で見つかる問題が無い`, async ({
        page,
      }) => {
        test.setTimeout(120_000);
        // 試しのデータの12月の場面（承認待ちなど）が出る日にする
        await at(page, "2026-12-28T10:00");
        await openWithTestData(page);
        await login(page, user.id);

        const nav = page.getByRole("navigation");
        const tabs = await buttonNames(nav.getByRole("button"));
        expect(tabs.length).toBeGreaterThan(0);
        const found: Found[] = [];
        for (const tab of tabs) {
          await nav.getByRole("button", { name: tab, exact: true }).click();
          await expect(
            nav.getByRole("button", { name: tab, exact: true }),
          ).toHaveAttribute("aria-pressed", "true");
          await eachView(page, tab, async (view) => {
            // 閉じた中身も見るため、開いて確かめる
            // 開くと数が減るため、閉じたものが無くなるまで先頭から開く
            const closed = page.locator("details:not([open]) > summary");
            while ((await closed.count()) > 0) {
              await closed.first().click();
            }
            found.push(...(await violationsOn(page, view)));
          });
        }
        expect(found).toEqual([]);
      });
    }
  });
}
