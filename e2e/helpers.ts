import {
  appendFileSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { expect, type Locator, type Page } from "@playwright/test";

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
  await loadTestData(page);
}

/** 開いている画面で、試しのデータを読み込む */
export async function loadTestData(page: Page) {
  await page.getByRole("button", { name: "試しのデータを読み込む" }).click();
  // 読み込むとログインの欄が出る。「はじめに」が消えるのを待つ
  await expect(page.getByRole("heading", { name: "はじめに" })).toBeHidden();
  // 読み込んだ後、画面は役割を選ぶボタンへフォーカスを移す（AC-K42）。移る前に入れ始めると、入れた文字が欄に入らないことがある（D-082）
  await expect(page.locator("#try-as-first")).toBeFocused();
}

/** 空白の無い17字、19字、14字の氏名。外国籍の人の氏名では珍しくない長さ */
const longNames = [
  "アレクサンドロフェルナンデスシルバ",
  "アレクサンドラ マリア フェルナンデス",
  "長谷川ウィリアムソン 健太郎",
] as const;

/** 試しのデータの4人のうち3人の氏名を長くする。氏名の長さで画面がはみ出さないかを確かめる時に、ログインの前に使う */
export async function useLongNames(page: Page) {
  await page.evaluate((names) => {
    const key = Object.keys(localStorage).find((k) => k.endsWith("employees"))!;
    const list = JSON.parse(localStorage.getItem(key)!) as { name: string }[];
    localStorage.setItem(
      key,
      JSON.stringify(
        list.map((one, i) => ({ ...one, name: names[i % 4] ?? one.name })),
      ),
    );
  }, longNames);
  await page.reload();
}

export async function login(page: Page, id: string, password = testPassword) {
  const idField = page.getByLabel("従業員番号", { exact: true });
  const passwordField = page.getByLabel("パスワード", { exact: true });
  await idField.fill(id);
  await passwordField.fill(password);
  // 欄に入った文字を先に確かめ、入れ損ねと、ログインの確かめの誤りを見分ける（D-082）
  await expect(idField).toHaveValue(id);
  await expect(passwordField).toHaveValue(password);
  await page.getByRole("button", { name: "ログイン" }).click();
  // スマートフォンではログアウトが「その他」の中にあるので、画面の切り替えの帯が出たことでも確かめる（AC-K86）
  const loggedIn = page
    .getByRole("navigation", { name: "画面の切り替え" })
    .or(page.getByRole("button", { name: "ログアウト" }))
    .first();
  const failed = page.getByRole("alert");
  await expect(loggedIn.or(failed).first()).toBeVisible();
  // 失敗した時は、画面に出た理由をそのまま示す
  expect(await failed.allTextContents()).toEqual([]);
  await expect(loggedIn).toBeVisible();
}

export async function switchUser(
  page: Page,
  id: string,
  password = testPassword,
) {
  await logout(page);
  await login(page, id, password);
}

/** ログアウトする。スマートフォンでは「その他」を開いてから押す（AC-K86） */
export async function logout(page: Page) {
  const button = page.getByRole("button", { name: "ログアウト" });
  const others = page.getByRole("button", { name: "その他" });
  if (await others.isVisible()) await others.click();
  await button.click();
}

/**
 * ボタンの読み上げの名前を並べる。件数を丸の数字で出すタブは、見える文字（承認3）と名前（承認（3件））が違うため、
 * aria-label があればそれを使う（AC-K89）
 */
export async function buttonNames(buttons: Locator) {
  return buttons.evaluateAll((elements) =>
    elements.map(
      (element) =>
        element.getAttribute("aria-label") ?? element.textContent ?? "",
    ),
  );
}

export async function openTab(page: Page, name: string | RegExp) {
  const nav = page.getByRole("navigation", { name: "画面の切り替え" });
  // 名前の頭で探す。名前の中に別の画面の名前を含む画面があっても取り違えないため
  const pattern =
    typeof name === "string"
      ? new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`)
      : name;
  const button = nav.getByRole("button", { name: pattern });
  const others = nav.getByRole("button", { name: "その他" });
  // 開き直した直後は、切り替えの帯がまだ出ていないことがある。出るのを待ってから、「その他」を開くかを決める
  await button.or(others).first().waitFor();
  // スマートフォンでは、下の帯に無い画面は「その他」を開いてから選ぶ（AC-K55）
  if (!(await button.isVisible())) await others.click();
  await button.click();
}

/**
 * 開いている画面を、画面の中の切り替え（締めと出力の「取り込みと設定」など）も順に開いて見る
 * 全部の画面を見る確かめで、切り替えの先を見落とさないために使う。visit には「締めと出力／取り込みと設定」のような名前を渡す
 */
export async function eachView(
  page: Page,
  tab: string,
  visit: (name: string) => Promise<void>,
) {
  await visit(tab);
  const others = page.locator('.sub-tabs button[aria-pressed="false"]');
  const names = await others.allTextContents();
  // 部品の名前が変わって、先を見ないまま通るのを防ぐ。締めと出力と会社のルールには、いつも切り替えがある
  if (tab === "締めと出力" || tab === "会社のルール")
    expect(names.length).toBeGreaterThan(0);
  for (const name of names) {
    await page.locator(".sub-tabs").getByRole("button", { name }).click();
    await visit(`${tab}／${name}`);
  }
}

/**
 * 見えている切り替え先の、閉じた中身を全部開く。開くと数が減るため、閉じたものが無くなるまで先頭から開く。
 * 隠れた切り替え先（書きかけを残すため、画面に残して隠している）は押せないので、eachView でそこに移った時に開く
 */
export async function openClosedDetails(page: Page) {
  const closed = page.locator("details:not([open]) > summary:visible");
  while ((await closed.count()) > 0) await closed.first().click();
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

/**
 * 紹介ページの画像を撮る時の書体。日本語の設定の Linux では、画面の書体（system-ui）が太字の無い書体になり、見出しとボタンが細く写る。
 * 利用者の Windows や Mac では太字で出るので、太字のある書体に替えてから撮る（RT-25）。動きの試験には使わない
 */
export async function useBoldCapableFont(page: Page) {
  await page.evaluate(async () => {
    document.documentElement.style.setProperty(
      "--font",
      '"Noto Sans CJK JP", "Noto Sans JP", sans-serif',
    );
    await document.fonts.ready;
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
  if (name.startsWith("about-")) {
    await expectPublishedImageMatches(page, name.slice("about-".length), data);
  }
}

const photoDirectory = "test-results/intro-photos";

/**
 * 紹介ページに載せた写真（public/about/images/名前.webp）が、今の画面と同じかを確かめる
 * 色や画面を変えたのに写真を撮り直さず、前の画面の写真が残ることがあった（2026-12-25 に3回）。その再発防止
 * 2つの画像をブラウザで同じ大きさに描き、色の違う点の割合を数える。WebP に縮めた時の小さな違いは数えない
 * 差し色だけを変えた時は、違う点が少なく色の差も小さいので、割合では見つけられない。
 * そのため、差し色（public/brand.css の --brand-color）に近い点も数え、今の画面にあるのに写真で4分の1より少なければ違いとする
 * （WebP に縮めると縁の点が減り、同じ画面でも写真の点は半分ほどになる。前の差し色の写真では0になる）
 * リリースPR（先が release）では、違えば落とす（INTRO_IMAGES_MUST_MATCH）。ほかのPRでは知らせるだけにし、版を出す前に1回撮り直す
 */
async function expectPublishedImageMatches(
  page: Page,
  name: string,
  screenshot: string,
) {
  let published: string;
  try {
    published = readFileSync(`public/about/images/${name}.webp`).toString(
      "base64",
    );
  } catch {
    return; // 紹介ページに載せていない画像
  }
  const brand = /--brand-color:\s*#([0-9a-f]{6})/i.exec(
    readFileSync("public/brand.css", "utf8"),
  )![1]!;
  const brandRgb = [0, 2, 4].map((i) => parseInt(brand.slice(i, i + 2), 16));
  // 画面の CSP は data: の画像を読ませないので、何も無いページで比べる
  const blank = await page.context().newPage();
  const { ratio, brandNow, brandPublished } = await blank.evaluate(
    async ([a, b, rgb]) => {
      const load = (src: string) =>
        new Promise<HTMLImageElement>((resolve, reject) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = reject;
          img.src = src;
        });
      const [now, old] = await Promise.all([
        load(`data:image/png;base64,${a}`),
        load(`data:image/webp;base64,${b}`),
      ]);
      const pixels = (img: HTMLImageElement) => {
        const canvas = document.createElement("canvas");
        canvas.width = now.naturalWidth;
        canvas.height = now.naturalHeight;
        const context = canvas.getContext("2d")!;
        context.drawImage(img, 0, 0, canvas.width, canvas.height);
        return context.getImageData(0, 0, canvas.width, canvas.height).data;
      };
      const x = pixels(now);
      const y = pixels(old);
      let differ = 0;
      let brandNow = 0;
      let brandPublished = 0;
      const nearBrand = (d: Uint8ClampedArray, i: number) =>
        Math.abs(d[i]! - rgb[0]!) <= 12 &&
        Math.abs(d[i + 1]! - rgb[1]!) <= 12 &&
        Math.abs(d[i + 2]! - rgb[2]!) <= 12;
      for (let i = 0; i < x.length; i += 4) {
        if (nearBrand(x, i)) brandNow += 1;
        if (nearBrand(y, i)) brandPublished += 1;
        if (
          Math.abs(x[i]! - y[i]!) > 32 ||
          Math.abs(x[i + 1]! - y[i + 1]!) > 32 ||
          Math.abs(x[i + 2]! - y[i + 2]!) > 32
        ) {
          differ += 1;
        }
      }
      return { ratio: differ / (x.length / 4), brandNow, brandPublished };
    },
    [screenshot, published, brandRgb] as const,
  );
  await blank.close();
  const percent = (ratio * 100).toFixed(1);
  const brandStale = brandNow >= 40 && brandPublished * 4 < brandNow;
  const stale = ratio > 0.01 || brandStale;
  if (process.env.UPDATE_INTRO_IMAGES === "1") {
    // 撮り直しの時（pnpm photos）は、違う写真だけを置き、比べた結果を残す。scripts/intro-photos.mjs が WebP にして差し替える
    mkdirSync(photoDirectory, { recursive: true });
    if (stale) {
      writeFileSync(
        `${photoDirectory}/${name}.png`,
        Buffer.from(screenshot, "base64"),
      );
    }
    appendFileSync(
      `${photoDirectory}/result.tsv`,
      `${name}\t${percent}\t${stale ? "違う" : "同じ"}\n`,
    );
    return;
  }
  if (!stale) return;
  const message = `紹介ページの写真 public/about/images/${name}.webp が今の画面と違います（色の違う点が ${percent}%、差し色 #${brand} の点が今の画面 ${brandNow}、写真 ${brandPublished}）。版を出す前に撮り直してください（docs/development.md）`;
  if (process.env.INTRO_IMAGES_MUST_MATCH === "1") {
    expect(stale, message).toBe(false);
  } else {
    console.log(`::warning title=紹介ページの写真::${message}`);
  }
}

/**
 * 勤務表を開き、動かさずに今月の合計と、日の行が rows 行見えることと、
 * 確定のボタンが表の後ろにあることを確かめる（AC-K46、使いやすさの目標 T-3）
 */
export async function expectTimesheetFirstView(page: Page, rows: number) {
  await openTab(page, "勤務表");
  await page.evaluate(() => window.scrollTo(0, 0));
  // スマートフォンの幅では、表ではなく1日1行の一覧（AC-K109）
  const table = page
    .getByRole("table", { name: /勤務表/ })
    .or(page.getByRole("list", { name: /勤務表/ }));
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
    .locator("tbody tr, .day-item")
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
