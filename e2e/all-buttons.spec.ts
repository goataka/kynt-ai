import { expect, test, type Page } from "@playwright/test";
import {
  buttonNames,
  eachView,
  login,
  openTab,
  openWithTestData,
} from "./helpers";

/*
 * 全部の画面のボタンを、1つずつ同じ所で続けて3回押し、2回目から後の押しで、保存した中身が変わらないことを確かめる
 * （不具合 D-091、D-113、版 0.14.0 の振り返りの RT-50）
 * 押して出た欄のボタンも、続けて押す。どの画面にどのボタンがあるかは画面から読むので、新しい画面も自動で入る
 * 1回が長いので、PRごとには動かさず、毎週の「続けて押す確かめ」（.github/workflows/repeat-press.yml）だけで動かす
 * 手元で動かす時：REPEAT_ROLE=E001 REPEAT_SIZE=390x740 pnpm e2e all-buttons --project パソコン
 */
const role = process.env.REPEAT_ROLE;
const [width = 390, height = 740] = (process.env.REPEAT_SIZE ?? "390x740")
  .split("x")
  .map(Number);
/** 見る画面。空なら全部 */
const only = process.env.REPEAT_TABS?.split(",").filter(Boolean) ?? [];
/** 見ない画面。長い画面を別の台で見る時に使う */
const without = process.env.REPEAT_WITHOUT?.split(",").filter(Boolean) ?? [];

/** 押した数だけ記録が残るのが正しいボタンと、わけ */
const repeatable: Readonly<Record<string, string>> = {
  JSONで書き出す: "書き出すたびに、最後に書き出した日時と監査ログを残す",
  監査ログの書き換えを確かめる: "確かめるたびに、確かめたことを監査ログに残す",
};

const buttons =
  "main button:visible:enabled, main summary:visible, .notice-panel button:visible";

/** 同じ形の行のボタンは、1つだけ見る。数字と氏名（「吉田 美咲（E011）」も）を消した名前で比べる */
const shapeOf = (text: string) =>
  text
    .replace(/\s+/g, " ")
    .replace(/[0-9０-９]+/g, "#")
    .replace(
      /[一-龠々]{1,4} [ぁ-んァ-ヶ一-龠ー]{1,7}(?=さん|の|を|$| |（)/g,
      "◯",
    )
    .slice(0, 60);

/** 保存した中身。書きかけの控えや、最後に使った時刻は除く */
const stored = (page: Page) =>
  page.evaluate(() =>
    JSON.stringify(
      Object.entries(localStorage)
        .filter(([key]) => !/draft|theme|seen|session|login/i.test(key))
        .sort(),
    ),
  );
const shownButtons = (page: Page) =>
  page.locator(buttons).evaluateAll((elements) =>
    elements.map((element, index) => ({
      index,
      name: (
        element.getAttribute("aria-label") ??
        element.textContent ??
        ""
      ).trim(),
    })),
  );

type Place = Readonly<{ indexes: number[]; names: string[] }>;

test("D-091 D-113 どの画面のボタンも、続けて押した2回目から後の押しで、保存した中身を変えない", async ({
  page,
}) => {
  test.skip(role === undefined, "毎週の「続けて押す確かめ」だけで動かす");
  test.setTimeout(80 * 60_000);
  await openWithTestData(page);
  await login(page, role!);
  const saved = await page.evaluate(() =>
    [localStorage, sessionStorage].map((storage) =>
      JSON.stringify(Object.entries(storage)),
    ),
  );
  const tabs = (
    await buttonNames(
      page
        .getByRole("navigation", { name: "画面の切り替え" })
        .getByRole("button"),
    )
  )
    .map((name) => name.replace(/[（(].*/, ""))
    .filter((name) => only.length === 0 || only.includes(name))
    .filter((name) => !without.includes(name));
  const views: string[] = [];
  for (const tab of tabs) {
    await openTab(page, tab);
    await eachView(page, tab, async (view) => {
      views.push(view);
    });
  }
  await page.setViewportSize({ width, height });

  const open = async (view: string) => {
    await page.evaluate((texts) => {
      for (const [i, storage] of [localStorage, sessionStorage].entries()) {
        storage.clear();
        for (const [key, value] of JSON.parse(texts[i]!))
          storage.setItem(key, value);
      }
    }, saved);
    await page.goto("./app/");
    const [tab, sub] = view.split("／");
    await openTab(page, tab!);
    if (sub)
      await page
        .locator(".sub-tabs")
        .getByRole("button", { name: sub })
        .click();
  };

  const found: string[] = [];
  const unread: string[] = [];
  let pressed = 0;
  for (const view of views) {
    const shapes = new Set<string>();
    const queue: Place[] = [];
    const add = async (base: Place, before: readonly string[]) => {
      for (const { index, name } of await shownButtons(page)) {
        const shape = [...base.names, name].map(shapeOf).join(">");
        if (before.includes(name) || shapes.has(shape)) continue;
        shapes.add(shape);
        queue.push({
          indexes: [...base.indexes, index],
          names: [...base.names, name],
        });
      }
    };
    await open(view);
    await add({ indexes: [], names: [] }, []);
    for (let place = queue.shift(); place; place = queue.shift()) {
      const path = `${view}：${place.names.map((name) => name.slice(0, 40)).join(" → ")}`;
      try {
        await open(view);
        for (const index of place.indexes.slice(0, -1)) {
          await page.locator(buttons).nth(index).click({ timeout: 3000 });
          await page.waitForTimeout(80);
        }
        const before = (await shownButtons(page)).map(({ name }) => name);
        const target = page.locator(buttons).nth(place.indexes.at(-1)!);
        await target.evaluate((element) =>
          element.scrollIntoView({ block: "center" }),
        );
        const box = (await target.boundingBox({ timeout: 3000 }))!;
        const url = page.url();
        const states: string[] = [];
        for (let count = 0; count < 3; count += 1) {
          await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
          await page.waitForTimeout(170);
          // 説明書などのページへ移った時は、そこまで
          if (page.url() !== url) break;
          states.push(await stored(page));
          // 押して出た欄のボタンも見る
          if (count === 0 && place.names.length < 2) await add(place, before);
        }
        pressed += 1;
        const isChanged = states
          .slice(1)
          .some((state, i) => state !== states[i]);
        if (isChanged && !(place.names.at(-1)! in repeatable)) found.push(path);
      } catch (error) {
        unread.push(`${path}（${String(error).slice(0, 80)}）`);
      }
    }
  }
  console.log(`${role} ${width}×${height}：${views.length}画面、${pressed}個`);
  expect(found, "2回目から後の押しで、保存した中身が変わる").toEqual([]);
  // 画面が変わって押せなかったものが多い時は、確かめになっていない
  expect(unread.length, unread.join("\n")).toBeLessThan(
    Math.max(3, pressed * 0.05),
  );
});
