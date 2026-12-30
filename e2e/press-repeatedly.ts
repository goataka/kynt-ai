import { expect, type Locator, type Page } from "@playwright/test";

/*
 * 同じ所を続けて押す確かめ（不具合 D-091）。画面の大きさ、押す所、間を変えて試す
 * 組み合わせを増やして確かめる時は、REPEAT_WIDE=1 を付けて動かす
 */
export const wide = process.env.REPEAT_WIDE === "1";
type Screens = readonly (readonly [width: number, height: number])[];
export const sizes: Screens = wide
  ? [
      [320, 640],
      [360, 740],
      [390, 660],
      [430, 700],
      [768, 900],
      [1024, 700],
      [1280, 700],
    ]
  : [
      [320, 640],
      [1280, 700],
    ];
const blocks = wide
  ? (["start", "center", "end"] as const)
  : (["center", "end"] as const);
/** 続けて押す間。読まずに押す人の速さで、画面が動き終わるのを待つための時間ではない */
const intervals = wide ? [150, 400] : [250];

/** 続けて押すボタンと、それで変わってよい分 */
export type Scene = Readonly<{ button: Locator; changed: readonly string[] }>;

/** 大きさ、押す所、間を変えて、同じ所を続けて押し、変わった分を確かめる。statesOf は、保存した中身を、比べる鍵と値にする */
export async function pressRepeatedly(
  page: Page,
  statesOf: (page: Page) => Promise<Readonly<Record<string, string>>>,
  openPanel: () => Promise<void>,
  openScene: (page: Page) => Promise<Scene>,
  screens = sizes,
) {
  const saved = await page.evaluate(() => JSON.stringify(localStorage));
  const app = page.url();
  const failures: string[] = [];
  for (const [width, height] of screens)
    for (const block of blocks)
      for (const interval of intervals)
        // ボタンのまん中と、下の端
        for (const part of [0.5, 0.97]) {
          await page.setViewportSize({ width, height });
          await page.evaluate((text) => {
            localStorage.clear();
            for (const [key, value] of Object.entries(JSON.parse(text)))
              localStorage.setItem(key, String(value));
          }, saved);
          // 続けて押した所に下のリンクが来て、説明書のページへ移ることがある
          if (new URL(page.url()).pathname !== new URL(app).pathname)
            await page.goto(app);
          await page.reload();
          await openPanel();
          const before = await statesOf(page);
          const { button, changed } = await openScene(page);
          await button.evaluate(
            (element, at) =>
              element.scrollIntoView({ block: at, inline: "center" }),
            block,
          );
          const box = (await button.boundingBox())!;
          for (let count = 0; count < 4; count += 1) {
            await page.mouse.click(
              box.x + box.width / 2,
              box.y + box.height * part,
            );
            await page.waitForTimeout(interval);
          }
          const after = await statesOf(page);
          const actual = [
            ...new Set([...Object.keys(before), ...Object.keys(after)]),
          ].filter((key) => before[key] !== after[key]);
          if (actual.sort().join() !== [...changed].sort().join())
            failures.push(
              `${width}×${height} ${block} ${interval}ミリ秒 ${part}：${actual.join("、") || "変わらない"}`,
            );
        }
  expect(failures).toEqual([]);
}
