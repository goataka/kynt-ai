import { expect, test } from "@playwright/test";
import { at, login, openTab, openWithTestData } from "./helpers";
import type { Page } from "@playwright/test";

/**
 * 紹介サイトの見出しの帯とボタンが、どの幅でも崩れないことの確かめ（D-073）
 * 幅を変えた時に、帯のリンクやボタンの文字が1文字ずつ折り返したり、帯の中の部品が重なったり、横にはみ出したりしないかを見る
 * 写真の比較と WCAG の確かめは決まった幅（パソコンと320ピクセル）でしか見ないので、その間の幅の崩れを見つけられなかった
 * 利用者：導入を考える会社の人（P-01、P-02）が、タブレットや小さめのノートパソコンで紹介サイトを読む時
 */
const pages = [
  { name: "紹介ページ", path: "./" },
  { name: "リリース情報", path: "./about/releases/" },
  { name: "機能一覧", path: "./about/features/" },
  { name: "使い方（機能リファレンス）", path: "./manual/feature-reference/" },
] as const;

/** 320ピクセルから広い画面までの、よく使う幅と、その間の幅 */
const widths = [320, 375, 480, 600, 640, 700, 768, 820, 900, 1024, 1280];

type Problem = Readonly<{ width: number; problem: string }>;

/**
 * 見出しの帯のリンクとボタン、ページの中のボタンの文字が、1行に収まっているか。帯の部品が重ならないか。横にはみ出さないか
 * 文字が折り返した数は、文字の範囲の矩形の行の数で数える
 */
function layoutProblems({
  width,
  scope,
}: Readonly<{ width: number; scope: string }>): Problem[] {
  const problems: Problem[] = [];
  // 文字の範囲の矩形を上から並べ、前の行の下より下で始まる矩形を次の行と数える。文字の大きさが違う部分（ロゴの読みがななど）は同じ行に数える
  const lineCount = (element: Element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const rects = [...range.getClientRects()]
      .filter((rect) => rect.width > 0 && rect.height > 0)
      .sort((a, b) => a.top - b.top);
    let lines = 0;
    let bottom = -Infinity;
    for (const rect of rects) {
      if (rect.top >= bottom - 1) {
        lines += 1;
        bottom = rect.bottom;
      } else {
        bottom = Math.max(bottom, rect.bottom);
      }
    }
    return lines;
  };
  const labelOf = (element: Element) =>
    (element.textContent ?? "").replace(/\s+/g, " ").trim();
  const single = [
    ...document.querySelectorAll(
      `${scope} a, ${scope} .logo, ${scope} button, a.button`,
    ),
  ].filter((element) => (element as HTMLElement).offsetParent !== null);
  for (const element of single) {
    const lines = lineCount(element);
    if (lines > 1) {
      problems.push({
        width,
        problem: `「${labelOf(element)}」が${lines}行に折り返している`,
      });
    }
  }
  const parts = [
    ...document.querySelectorAll(`${scope} .logo, ${scope} .header-nav > *`),
  ].filter((element) => (element as HTMLElement).offsetParent !== null);
  const boxes = parts.map((element) => ({
    label: labelOf(element),
    rect: element.getBoundingClientRect(),
  }));
  boxes.forEach((a, i) =>
    boxes.slice(i + 1).forEach((b) => {
      const overlap =
        Math.min(a.rect.right, b.rect.right) -
          Math.max(a.rect.left, b.rect.left) >
          1 &&
        Math.min(a.rect.bottom, b.rect.bottom) -
          Math.max(a.rect.top, b.rect.top) >
          1;
      if (overlap) {
        problems.push({
          width,
          problem: `見出しの帯の「${a.label}」と「${b.label}」が重なっている`,
        });
      }
    }),
  );
  const overflow = document.documentElement.scrollWidth - window.innerWidth;
  if (overflow > 1) {
    problems.push({ width, problem: `横に${overflow}ピクセルはみ出している` });
  }
  return problems;
}

/**
 * 本文の崩れ。見出し、段落、カードの文字が1、2文字ずつ折り返していないか。本文の部品が画面の横からはみ出していないか。
 * 同じ並びのカードが重なっていないか。帯のほかに本文も崩れていないかを見る（D-074）
 */
function bodyProblems(width: number): Problem[] {
  const problems: Problem[] = [];
  const labelOf = (element: Element) =>
    (element.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 20);
  const visible = (element: Element) =>
    (element as HTMLElement).offsetParent !== null;
  const lineCount = (element: Element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const rects = [...range.getClientRects()]
      .filter((rect) => rect.width > 0 && rect.height > 0)
      .sort((a, b) => a.top - b.top);
    let lines = 0;
    let bottom = -Infinity;
    for (const rect of rects) {
      if (rect.top >= bottom - 1) {
        lines += 1;
        bottom = rect.bottom;
      } else {
        bottom = Math.max(bottom, rect.bottom);
      }
    }
    return lines;
  };
  const texts = [
    ...document.querySelectorAll(
      "main h1, main h2, main h3, main p, main li, main dt, main dd, main th, main td, main figcaption",
    ),
  ].filter(visible);
  for (const element of texts) {
    const chars = [...(element.textContent ?? "").replace(/\s+/g, "")].length;
    const lines = lineCount(element);
    if (chars >= 4 && lines > 1 && lines * 2 >= chars) {
      problems.push({
        width,
        problem: `「${labelOf(element)}」が${chars}文字で${lines}行に折り返している`,
      });
    }
  }
  const parts = [
    ...document.querySelectorAll(
      "main h1, main h2, main h3, main p, main li, main img, main table, main pre, main figure, main a",
    ),
  ].filter(visible);
  for (const element of parts) {
    if (element.closest(".table-scroll, .table-wrap, pre")) continue;
    const rect = element.getBoundingClientRect();
    if (rect.right > window.innerWidth + 1 || rect.left < -1) {
      problems.push({
        width,
        problem: `「${labelOf(element) || element.tagName}」が画面の横からはみ出している`,
      });
    }
  }
  for (const list of document.querySelectorAll("main ul, main ol")) {
    const items = [...list.children].filter(visible);
    const boxes = items.map((item) => ({
      label: labelOf(item),
      rect: item.getBoundingClientRect(),
    }));
    boxes.forEach((a, i) =>
      boxes.slice(i + 1).forEach((b) => {
        const overlap =
          Math.min(a.rect.right, b.rect.right) -
            Math.max(a.rect.left, b.rect.left) >
            1 &&
          Math.min(a.rect.bottom, b.rect.bottom) -
            Math.max(a.rect.top, b.rect.top) >
            1;
        if (overlap) {
          problems.push({
            width,
            problem: `「${a.label}」と「${b.label}」が重なっている`,
          });
        }
      }),
    );
  }
  for (const image of document.querySelectorAll("main img")) {
    const img = image as HTMLImageElement;
    if (visible(img) && img.complete && img.naturalWidth === 0) {
      problems.push({ width, problem: `画像「${img.alt}」が読めない` });
    }
  }
  return problems;
}

/** CI のログに、ページ全体の写真を出す（scripts/extract-visual-images.mjs で取り出して目で見る） */
async function logFullPage(page: Page, name: string) {
  if (!process.env.CI) return;
  const data = (
    await page.screenshot({ type: "jpeg", quality: 50, fullPage: true })
  ).toString("base64");
  const size = 4000;
  for (let i = 0; i * size < data.length; i += 1) {
    console.log(`VISUAL ${name} ${i} ${data.slice(i * size, (i + 1) * size)}`);
  }
}

for (const target of pages) {
  test(`${target.name}は、320ピクセルから1280ピクセルのどの幅でも、本文の見出し、カード、画像が崩れない`, async ({
    page,
  }, testInfo) => {
    const problems: Problem[] = [];
    for (const width of widths) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(target.path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await page.waitForLoadState("load");
      problems.push(...(await page.evaluate(bodyProblems, width)));
      // 写真はオーナーが崩れを見た機能一覧だけ出す。使い方のページは長く、全体の写真を撮れる高さを超える
      if (
        testInfo.project.name === "パソコン" &&
        target.path === "./about/features/"
      ) {
        const slug = target.path.replace(/[^a-z]+/g, "-").replace(/^-|-$/g, "");
        await logFullPage(page, `layout-${slug || "top"}-${width}`);
      }
    }
    expect(problems).toEqual([]);
  });

  test(`${target.name}は、320ピクセルから1280ピクセルのどの幅でも、見出しの帯とボタンが崩れない`, async ({
    page,
  }) => {
    const problems: Problem[] = [];
    for (const width of widths) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(target.path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      problems.push(
        ...(await page.evaluate(layoutProblems, {
          width,
          scope: ".site-header",
        })),
      );
    }
    expect(problems).toEqual([]);
  });
}

test("アプリの上の帯は、人事・労務でログインした時に、320ピクセルから1280ピクセルのどの幅でも崩れない", async ({
  page,
}) => {
  await openWithTestData(page);
  await login(page, "E002");
  const problems: Problem[] = [];
  for (const width of widths) {
    await page.setViewportSize({ width, height: 800 });
    problems.push(
      ...(await page.evaluate(layoutProblems, { width, scope: ".app-bar" })),
    );
  }
  expect(problems).toEqual([]);
});

test(
  "AC-G32 締め済みの人がいる月も、幅1440pxなら締めの表の主な列が横に動かさずに見える。狭い幅で右へ動かしても、合計の数が左の名前に隠れない",
  { tag: ["@UC-03", "@P-02"] },
  async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await at(page, "2026-12-18T09:00");
    await openWithTestData(page);
    await login(page, "E002");
    await openTab(page, "締めと出力");
    await page.getByLabel("対象月", { exact: true }).fill("2026-11");
    await expect(
      page.getByRole("button", { name: "E004の締めを解除する" }),
    ).toBeVisible();
    const table = page.getByRole("table", { name: /分の給与向けの集計/ });
    const frame = page.locator(".table-scroll").filter({ has: table });
    expect(
      await frame.evaluate((e) => e.scrollWidth - e.clientWidth),
    ).toBeLessThanOrEqual(0);

    // 左に留まる幅は、合計の行も人の行も同じ。どこまで動かしても、合計の数だけが隠れることは無い
    await page.setViewportSize({ width: 393, height: 659 });
    const widths = await table
      .locator("tbody tr > :first-child:not([colspan])")
      .evaluateAll((cells) => [
        ...new Set(
          cells.map((c) => Math.round(c.getBoundingClientRect().width)),
        ),
      ]);
    expect(widths).toHaveLength(1);
    await table
      .locator(".total-row")
      .evaluate((row) => row.scrollIntoView({ block: "center" }));
    for (const left of [100, 200, 300, 400]) {
      await frame.evaluate((e, to) => (e.scrollLeft = to), left);
      const covered = await table.evaluate((element, stuck) => {
        const box = element.parentElement!.getBoundingClientRect();
        return [...element.querySelectorAll(".total-row > .num")]
          .filter((cell) => {
            const { left, right, top, bottom } = cell.getBoundingClientRect();
            const middle = (left + right) / 2;
            if (middle < box.left + stuck + 2 || middle > box.right)
              return false;
            const front = document.elementFromPoint(middle, (top + bottom) / 2);
            return front !== cell;
          })
          .map((cell) => cell.textContent);
      }, widths[0]!);
      expect(covered, `右へ${left}px`).toEqual([]);
    }
  },
);
