import { expect, test, type Page } from "@playwright/test";
import {
  at,
  buttonNames,
  login,
  openTab,
  openWithTestData,
  useLongNames,
  eachView,
} from "./helpers";

/**
 * スマートフォンの幅で、ログインした後の全てのタブが横にはみ出さないかを確かめる（使いやすさの見直し2、要件 K-05、受け入れ基準 AC-K06）
 * 権限ごとに試しのデータでログインし、出るタブを順に開く。閉じた中身と、登録の欄も開いて見る
 * ページ全体に横のスクロールが出ないこと。表は表の囲みの中だけで横に動くのは良い
 * 利用者：スマートフォンで打刻と申請をする人（P-05）と、外出先で承認や状況を見る人（P-02、P-03）
 * このファイルは playwright.config.ts のスマートフォンの組（名前が mobile.spec.ts で終わる）で動く
 */
const users = [
  { id: "E001", role: "システム管理者" },
  { id: "E002", role: "人事・労務" },
  { id: "E003", role: "上長" },
  { id: "E004", role: "従業員" },
  { id: "E010", role: "監査" },
] as const;

/** 開くと登録の欄が出るボタン。欄の幅も見るために押す */
const formOpeners = ["新しい従業員を登録する", "新しい勤務形態を足す"];

/** ページ全体の横にはみ出した幅。表の囲みの中で横に動く分は含まない */
async function sideOverflow(page: Page) {
  return page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
}

/** はみ出している要素を、直す時の手がかりとして返す */
async function overflowingElements(page: Page) {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll("main *"))
      .filter((element) => {
        const box = element.getBoundingClientRect();
        if (box.right <= window.innerWidth + 1) return false;
        // 横に動かせる囲みの中は、はみ出しではない
        let parent = element.parentElement;
        while (parent) {
          const style = getComputedStyle(parent);
          if (style.overflowX === "auto" || style.overflowX === "scroll") {
            return false;
          }
          parent = parent.parentElement;
        }
        return true;
      })
      .slice(0, 5)
      .map(
        (element) =>
          `${element.tagName.toLowerCase()}「${(element.textContent ?? "").slice(0, 30)}」`,
      ),
  );
}

/**
 * 確かめる幅。端末の幅のほかに、WCAG 1.4.10 の320ピクセル（画面を400%に拡大した時の幅）でも見る（QA-08）
 * 利用者：小さいスマートフォンの人と、弱視で画面を大きくして使う人
 */
const widths = [
  { label: "スマートフォンの幅", viewport: undefined },
  { label: "320ピクセルの幅", viewport: { width: 320, height: 640 } },
] as const;

for (const { label, viewport } of widths) {
  for (const user of users) {
    test(`AC-K06 K-05 ${user.role}（${user.id}）で出る全てのタブが、${label}で横にはみ出さない`, async ({
      page,
    }) => {
      test.setTimeout(120_000);
      if (viewport) await page.setViewportSize(viewport);
      // 試しのデータの12月の場面（承認待ちなど）が出る日にする
      await at(page, "2026-12-28T10:00");
      await openWithTestData(page);
      // 氏名の長い人がいても、はみ出さない
      await useLongNames(page);
      await login(page, user.id);

      const nav = page.getByRole("navigation", { name: "画面の切り替え" });
      // 下の帯に無い画面も含めて、全部の画面を順に開く。「その他」は画面ではないので除く（AC-K55）
      const tabs = (
        await buttonNames(nav.getByRole("button", { includeHidden: true }))
      ).filter((name) => name !== "その他" && name !== "閉じる");
      expect(tabs.length).toBeGreaterThan(0);
      const found: string[] = [];
      for (const tab of tabs) {
        await openTab(page, tab);
        await expect(
          nav.getByRole("button", {
            name: tab,
            exact: true,
            includeHidden: true,
          }),
        ).toHaveAttribute("aria-pressed", "true");
        await eachView(page, tab, async (view) => {
          // 開くと数が減るため、閉じたものが無くなるまで先頭から開く
          const closed = page.locator("details:not([open]) > summary");
          while ((await closed.count()) > 0) {
            await closed.first().click();
          }
          for (const name of formOpeners) {
            const opener = page.getByRole("button", { name, exact: true });
            if ((await opener.count()) > 0) await opener.click();
          }
          if ((await sideOverflow(page)) > 1) {
            found.push(
              `${view}：${(await overflowingElements(page)).join("、")}`,
            );
          }
        });
      }
      expect(found).toEqual([]);
    });
  }
}
