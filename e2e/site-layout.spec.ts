import { expect, test } from "@playwright/test";
import { login, openWithTestData } from "./helpers";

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

for (const target of pages) {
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
