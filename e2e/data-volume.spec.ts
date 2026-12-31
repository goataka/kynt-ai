import { expect, test, type Page } from "@playwright/test";
import { CollectionName } from "../src/data/collection-store";
import {
  storageKey,
  toStoredJson,
} from "../src/data/local-storage/local-storage-store";
import { releaseKeyPrefix } from "../src/data/local-storage/browser-storage";
import { createCredential } from "../src/usecases/auth";
import {
  createVolumeData,
  storageSizeOf,
  volumeAdminId,
  volumeMonth,
  type VolumeCollections,
} from "../src/testing/volume-data";
import { at, login, openTab } from "./helpers";

/** 公開版の保存のキー。画面は、この接頭辞の付いたキーを読む（browser-storage.ts） */
const releaseKey = (name: CollectionName) =>
  `${releaseKeyPrefix}${storageKey(name)}`;

/**
 * データの量。実際のブラウザ（runner の Chrome）で、LocalStorage の上限と、主な画面の時間を測ってログに出す
 * 結果と読み方は docs/references/data-volume.md。ユースケースだけの時間は src/testing/volume.test.ts
 * 時間の上限は、普段の自動確認を落とさないよう緩くしてある
 */

/** 量を測るための架空のデータの、管理者のパスワード。試し用の値で、ほかでは使わない */
const volumePassword = "volume-test";

/** 上限を確かめる人数と、画面の時間を測る人数 */
const fitCounts = [50, 100, 130, 150, 200, 300, 1000];
const screenCounts = [30, 100];

/** 書く順。上限を超えた時に、どこで超えたかが分かるように、小さいものから書く */
const writeOrder: readonly CollectionName[] = [
  "settings",
  "workStyles",
  "employees",
  "credentials",
  "monthlyRecords",
  "monthlyCloses",
  "shiftAssignments",
  "requests",
  "punches",
  "auditLogs",
];

async function volumeData(count: number) {
  const credential = await createCredential(
    volumeAdminId,
    volumePassword,
    "2026-10-01T00:00:00.000Z",
  );
  return createVolumeData(count, credential);
}

/** 今の保存を消して、データを入れる。上限を超えたら、そこで止めて超えた集まりを返す */
async function store(page: Page, data: VolumeCollections) {
  await page.evaluate(() => localStorage.clear());
  for (const name of writeOrder) {
    const failed = await page.evaluate(
      ([key, json]) => {
        try {
          localStorage.setItem(key, json);
          return undefined;
        } catch (error) {
          return error instanceof DOMException ? error.name : String(error);
        }
      },
      [releaseKey(name), toStoredJson(data[name])] as const,
    );
    if (failed) return { failedAt: name, error: failed };
  }
  return undefined;
}

async function timed(work: () => Promise<unknown>) {
  const start = Date.now();
  await work();
  return Date.now() - start;
}

const log = (lines: readonly string[]) =>
  console.log(["データの量の測定（e2e、Chrome）", ...lines].join("\n"));

test("データの量 LocalStorage の上限を測る（K-09、AC-K03）", async ({
  page,
}) => {
  test.setTimeout(600_000);
  await page.goto("./app/");
  // 1つのキーに入る最大の文字数を、英数字と日本語で探す
  const limits = await page.evaluate(() => {
    const largest = (char: string) => {
      let low = 0;
      let high = 1 << 25;
      while (low < high) {
        const middle = Math.ceil((low + high) / 2);
        try {
          localStorage.setItem("kynt-ai:probe", char.repeat(middle));
          low = middle;
        } catch {
          high = middle - 1;
        }
        localStorage.removeItem("kynt-ai:probe");
      }
      return low;
    };
    localStorage.clear();
    return { ascii: largest("a"), japanese: largest("試") };
  });
  const lines = [
    `1つのキーに入る文字数 英数字${limits.ascii} 日本語${limits.japanese}`,
  ];
  for (const count of fitCounts) {
    const data = await volumeData(count);
    const size = storageSizeOf(data, releaseKey);
    const failed = await store(page, data);
    lines.push(
      `${count}人 文字数${size.characters} ${
        failed
          ? `入らない（${failed.failedAt}で${failed.error}）`
          : "すべて入った"
      }`,
    );
  }
  await page.evaluate(() => localStorage.clear());
  log(lines);
  expect(limits.ascii).toBeGreaterThan(0);
});

for (const count of screenCounts) {
  test(`データの量 ${count}人の1か月分で主な画面の時間を測る（K-01）`, async ({
    page,
  }) => {
    test.setTimeout(300_000);
    // 緩い上限。これを超えるほど遅い時だけ落ちる
    const limit = { timeout: 60_000 };
    const data = await volumeData(count);
    const last = `試験 ${String(count).padStart(4, "0")}`;
    await at(page, `${volumeMonth}-30T21:00`);
    await page.goto("./app/");
    expect(await store(page, data)).toBeUndefined();
    // 1つずつすぐにログに出す。途中で落ちても、それまでの時間が残る
    const measure = async (label: string, work: () => Promise<unknown>) =>
      log([`${count}人 ${label} ${await timed(work)}ms`]);

    await measure("開く", async () => {
      await page.reload();
      await expect(page.getByRole("button", { name: "ログイン" })).toBeVisible(
        limit,
      );
    });
    await measure("ログイン（パスワードの確かめを含む）", () =>
      login(page, volumeAdminId, volumePassword),
    );
    await measure("勤務表を開く", async () => {
      await openTab(page, "勤務表");
      await expect(
        page.getByRole("table", { name: /さんの2026-11の勤務表/ }),
      ).toBeVisible(limit);
    });
    await measure("勤務表の人を変える", async () => {
      await page
        .getByLabel("対象の人")
        .selectOption({ label: `V${String(count).padStart(4, "0")} ${last}` });
      await expect(
        page.getByRole("table", { name: `${last}さんの2026-11の勤務表` }),
      ).toBeVisible(limit);
    });
    await measure("36協定を開く", async () => {
      await openTab(page, "36協定");
      await expect(
        page.getByRole("table", { name: "2026-11の時間外と休日労働" }),
      ).toBeVisible(limit);
    });
    await measure("状況を開く", async () => {
      await openTab(page, "状況");
      await expect(
        page.getByRole("table", { name: /の出勤の状況$/ }),
      ).toBeVisible(limit);
    });
    await measure("締めの段階を開く", async () => {
      await page.getByRole("button", { name: "締め", exact: true }).click();
      await expect(
        page.getByRole("table", {
          name: /^2026-11の、.+（\d+人）の締めの段階$/,
        }),
      ).toBeVisible(limit);
    });
    await measure("締めと出力を開く", async () => {
      await openTab(page, "締めと出力");
      await expect(
        page.getByRole("table", {
          name: "2026-11分の給与向けの集計（時間は分）",
        }),
      ).toBeVisible(limit);
    });
    await measure("割増の分を開く", async () => {
      const views = page.locator(".sub-tabs");
      await views.getByRole("button", { name: "割増の分" }).click();
      await expect(
        page.getByRole("heading", { name: /割増/ }).first(),
      ).toBeVisible(limit);
      await views.getByRole("button", { name: "締めの状況" }).click();
    });
    await measure("給与向けのCSVを書き出す", async () => {
      const download = page.waitForEvent("download", limit);
      await page
        .getByRole("button", { name: "給与向けのCSVを書き出す" })
        .click();
      // 11月はまだ締めていないので、未確定であることを確かめてから書き出す（AC-G08）
      await page.getByRole("button", { name: "未確定のまま書き出す" }).click();
      await download;
    });
    // ログインと、未確定のまま書き出した分（AC-G08）の監査ログが2件増える
    const shown = `${(data.auditLogs as unknown[]).length + 2}件`;
    await measure(`監査ログを開く（${shown}、表は500件まで）`, async () => {
      await openTab(page, "監査ログ");
      await expect(page.getByText(shown, { exact: true })).toBeVisible(limit);
    });
    await measure("監査ログを人で絞る", async () => {
      await page.getByLabel("操作した人").selectOption(volumeAdminId);
      await expect(page.getByText(shown, { exact: true })).toBeHidden(limit);
    });
    await measure("監査ログをCSVで書き出す", async () => {
      await page.getByLabel("操作した人").selectOption("");
      const download = page.waitForEvent("download", limit);
      await page
        .getByRole("button", { name: "監査ログをCSVで書き出す" })
        .click();
      await download;
    });
    await measure("打刻の画面に戻る", async () => {
      await openTab(page, "打刻");
      await expect(
        page.getByRole("button", { name: "出勤", exact: true }),
      ).toBeVisible(limit);
    });
    await at(page, "2026-12-01T09:00");
    await measure("管理者が打刻する（打刻と監査ログを書き直す）", async () => {
      await page.getByRole("button", { name: "出勤", exact: true }).click();
      await expect(
        page.getByRole("list", { name: "今日の打刻" }).getByText("出勤"),
      ).toBeVisible(limit);
    });
    // ほかの従業員が同じ時間帯に打刻する（K-01）。上長でない人
    const member = `V${String(count - 1).padStart(4, "0")}`;
    await page.getByRole("button", { name: "ログアウト" }).click();
    await measure("従業員がログインする", () =>
      login(page, member, volumePassword),
    );
    await at(page, "2026-12-01T09:01");
    await measure("従業員が打刻する", async () => {
      await page.getByRole("button", { name: "出勤", exact: true }).click();
      await expect(
        page.getByRole("list", { name: "今日の打刻" }).getByText("出勤"),
      ).toBeVisible(limit);
    });
    await expect(page.getByRole("alert")).toHaveCount(0);
  });
}
