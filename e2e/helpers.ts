import { expect, type Page } from "@playwright/test";

/** 試しのデータの全員のパスワード。架空の会社のもので、本物の情報ではない */
export const testPassword = "kynt-demo";

/**
 * 試しのデータの「今日」。試しのデータは 2026年12月の決まった日付で作ってあり、
 * 本当の日付が進むと、打刻漏れの知らせや月の変わり目で画面が変わるため、時計をここに合わせる
 */
export const testDataNow = "2026-12-15T10:00:00+09:00";

/** at で時計を合わせたページ。page.clock は合わせたかどうかを教えないので、ここで覚える */
const clockSet = new WeakSet<Page>();

/** 何も保存されていない状態で開き、試しのデータを読み込む。時計は試しのデータの「今日」から進む */
export async function openWithTestData(page: Page) {
  // テストが先に at で時計を合わせている時は、その時計のままにする
  if (!clockSet.has(page)) {
    await page.clock.install({ time: new Date(testDataNow) });
  }
  await page.goto("./app/");
  await page.getByRole("button", { name: "試しのデータを読み込む" }).click();
  // 読み込むとログインの欄が出る。「はじめに」が消えるのを待つ
  await expect(page.getByRole("heading", { name: "はじめに" })).toBeHidden();
}

export async function login(page: Page, id: string, password = testPassword) {
  await page.getByLabel("従業員番号", { exact: true }).fill(id);
  await page.getByLabel("パスワード", { exact: true }).fill(password);
  await page.getByRole("button", { name: "ログイン" }).click();
  const loggedIn = page.getByRole("button", { name: "ログアウト" });
  const failed = page.getByRole("alert");
  await expect(loggedIn.or(failed)).toBeVisible();
  // 失敗した時は、画面に出た理由をそのまま示す
  expect(await failed.allTextContents()).toEqual([]);
  await expect(loggedIn).toBeVisible();
}

export async function switchUser(
  page: Page,
  id: string,
  password = testPassword,
) {
  await page.getByRole("button", { name: "ログアウト" }).click();
  await login(page, id, password);
}

export async function openTab(page: Page, name: string | RegExp) {
  const nav = page.getByRole("navigation", { name: "画面の切り替え" });
  // 名前の頭で探す。「休暇」と「休日と休暇」のように、名前の中に別の名前を含む画面があるため
  const pattern =
    typeof name === "string"
      ? new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`)
      : name;
  const button = nav.getByRole("button", { name: pattern });
  // スマートフォンでは、下の帯に無い画面は「その他」を開いてから選ぶ（AC-K55）
  if (!(await button.isVisible())) {
    await nav.getByRole("button", { name: "その他" }).click();
  }
  await button.click();
}

/** 画面の時計を日本時間の日時に合わせる（例 "2026-12-01T09:00"）。時計はこれで合わせ、page.clock を直に使わない */
export async function at(page: Page, dateTime: string) {
  clockSet.add(page);
  await page.clock.setFixedTime(new Date(`${dateTime}:00+09:00`));
}

/** 時計を合わせて打刻し、今日の打刻に出るのを待つ */
export async function punch(page: Page, dateTime: string, kind: string) {
  await at(page, dateTime);
  await page.getByRole("button", { name: kind, exact: true }).click();
  await expect(
    page.getByRole("list", { name: "今日の打刻" }).getByText(kind),
  ).toBeVisible();
}

/**
 * 撮った画像を、CI のログにも文字（base64）で出す。CI の外では何もしない
 * 成果物を取り出せない所からでも、ログから画像に戻せるようにする。比べるだけなら小さな JPEG、紹介ページに載せる画像は PNG にする
 * 1行を短く区切り、「VISUAL 名前 番号 文字」の形にする。戻し方は docs/design/visual-guidelines.md
 */
/**
 * 紹介ページの画像を撮るブラウザの言葉を日本語にする。
 * 月や日付の欄の表示（「December 2026」「12/18/2026」）は、locale ではなくブラウザ自体の言葉で決まる。
 * Linux の Chrome は --lang を見ず、LANGUAGE と LANG の環境変数で決めるので、環境変数で渡す
 * （--lang は WebKit が起動できなくなるので渡さない）
 */
export const japaneseBrowserLaunchOptions = {
  env: {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    ),
    LANGUAGE: "ja",
    LANG: "ja_JP.UTF-8",
  },
};

/** 画像に、キーボードの位置（選んだ状態の欄）が写らないようにする */
export async function blurFocus(page: Page) {
  await page.evaluate(() => {
    const active = document.activeElement;
    if (active instanceof HTMLElement) active.blur();
  });
}

export async function logScreenshot(
  page: Page,
  name: string,
  type: "jpeg" | "png",
) {
  if (!process.env.CI) return;
  const image = await page.screenshot(
    type === "jpeg" ? { type, quality: 70, scale: "css" } : { type },
  );
  const data = image.toString("base64");
  const size = 4000;
  for (let i = 0; i * size < data.length; i += 1) {
    console.log(`VISUAL ${name} ${i} ${data.slice(i * size, (i + 1) * size)}`);
  }
}

/**
 * 勤務表を開き、動かさずに今月の合計と、日の行が rows 行見えることと、
 * 確定のボタンが表の後ろにあることを確かめる（AC-K46、使いやすさの目標 T-3）
 */
export async function expectTimesheetFirstView(page: Page, rows: number) {
  await openTab(page, "勤務表");
  await page.evaluate(() => window.scrollTo(0, 0));
  const table = page.getByRole("table", { name: /勤務表/ });
  // 落ちた時に、どの帯が高いかが分かるよう、表より上の部分の位置と高さを添える
  const layout = await page.evaluate(() =>
    [
      "header",
      ".site-switch",
      ".notices",
      ".tab-groups",
      "h2",
      ".month-bar",
      ".summary-tiles",
      "thead",
    ].map((selector) => {
      const box = document.querySelector(selector)?.getBoundingClientRect();
      return `${selector}:${Math.round(box?.top ?? -1)}+${Math.round(box?.height ?? -1)}`;
    }),
  );
  await expect(
    page.locator(".summary-tiles"),
    `表より上の部分（上端+高さ）：${layout.join(" ")}、画面の高さ：${page.viewportSize()?.height}`,
  ).toBeInViewport({ ratio: 1 });
  // 表は横に動かして読むため（AC-K44）、行が縦に画面の中に収まっているかで確かめる
  const row = await table
    .locator("tbody tr")
    .nth(rows - 1)
    .boundingBox();
  const height = page.viewportSize()?.height ?? 0;
  expect(
    row !== null && row.y >= 0 && row.y + row.height <= height,
    `表より上の部分（上端+高さ）：${layout.join(" ")}、${rows}行目：${Math.round(row?.y ?? -1)}+${Math.round(row?.height ?? -1)}、画面の高さ：${height}`,
  ).toBe(true);
  const tableBox = await table.boundingBox();
  const confirm = await page
    .getByRole("button", { name: "この月の勤務表を確定する" })
    .boundingBox();
  if (tableBox === null || confirm === null) {
    throw new Error("勤務表か確定のボタンが見つかりません");
  }
  expect(confirm.y).toBeGreaterThan(tableBox.y + tableBox.height);
}

/**
 * 確定、承認、締めの前の知らせ（AC-G12）が出ていたら、進める。出るかは、期間が終わったかと、要確認の日があるかで決まる
 * 押した時の画面の変化はその場で済むので、押した直後に確かめられる
 */
export async function passCloseWarning(page: Page, proceed: string | RegExp) {
  const button = page.getByRole("button", { name: proceed });
  if (!(await button.isVisible())) return;
  // 要確認の日を残したまま承認や締めで進める時は、理由を書く（AC-G19）
  const reason = page.getByLabel("直さないまま進める理由（必須）");
  if (await reason.isVisible()) await reason.fill("要確認の日は別に確かめた");
  await button.click();
}

/**
 * 本人の月の確定を進める。知らせがある時は「このまま確定する」、無い時も確かめの「確定する」が出る（AC-G15、不具合 D-035）
 */
export const confirmMonthProceed = /^(このまま)?確定する$/;
