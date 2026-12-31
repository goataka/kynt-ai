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
  type VolumeCollections,
} from "../src/testing/volume-data";
import { at, login, openTab } from "./helpers";

/** 公開版の保存のキー。画面は、この接頭辞の付いたキーを読む（browser-storage.ts） */
const releaseKey = (name: CollectionName) =>
  `${releaseKeyPrefix}${storageKey(name)}`;

/**
 * 実証版の上限の想定（30人で3か月）。対応するブラウザ（Chrome、Firefox、Safari）で、
 * データが入ることと、打刻、月の集計、承認の一覧、CSVの書き出しの時間を測ってログに出す。QA-01
 * 結果と読み方は docs/references/data-volume.md。1か月で人数を変えた測り方は data-volume.spec.ts
 * 時間の上限は、普段の自動確認を落とさないよう緩くしてある
 */

/** 量を測るための架空のデータの、全員のパスワード。試し用の値で、ほかでは使わない */
const volumePassword = "volume-test";
const count = 30;
const months = 3;

async function upperLimitData() {
  const credential = await createCredential(
    volumeAdminId,
    volumePassword,
    "2026-08-01T00:00:00.000Z",
  );
  return createVolumeData(count, credential, { months, monthEnd: true });
}

/** 今の保存を消して、データを入れる。入らなかった時は、入らなかった集まりを返す */
async function store(page: Page, data: VolumeCollections) {
  return page.evaluate(
    (entries) => {
      localStorage.clear();
      for (const [key, json] of entries) {
        try {
          localStorage.setItem(key, json);
        } catch (error) {
          return `${key}で${error instanceof DOMException ? error.name : String(error)}`;
        }
      }
      return undefined;
    },
    Object.values(CollectionName).map(
      (name) => [releaseKey(name), toStoredJson(data[name])] as const,
    ),
  );
}

const log = (browser: string, lines: readonly string[]) =>
  console.log(
    [
      `上限の想定の測定（e2e、${browser}、${count}人で${months}か月）`,
      ...lines,
    ].join("\n"),
  );

test("上限の想定 30人で3か月のデータが入るかと、ブラウザの容量の上限を測る（QA-01、K-09）", async ({
  page,
  browserName,
}) => {
  test.setTimeout(300_000);
  const data = await upperLimitData();
  const size = storageSizeOf(data, releaseKey);
  await page.goto("./app/");
  // 空の時に、1つのキーに入る最大の文字数を探す。ブラウザごとの上限の目安になる
  const limit = await page.evaluate(() => {
    localStorage.clear();
    let low = 0;
    let high = 1 << 24;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      try {
        localStorage.setItem("kynt-ai:probe", "a".repeat(middle));
        low = middle;
      } catch {
        high = middle - 1;
      }
      localStorage.removeItem("kynt-ai:probe");
    }
    return low + "kynt-ai:probe".length;
  });
  const failed = await store(page, data);
  // 入った後に、画面と同じく監査ログを書き直せるか。文字を置き換えただけの文字列と、バイトの列から作り直した文字列で比べる（AC-K23）
  const rewrite = failed
    ? "測らない"
    : await page.evaluate((key) => {
        const json = JSON.stringify(
          JSON.parse(localStorage.getItem(key) ?? "[]"),
        );
        const replaced = json.replace(
          /[^\u0000-\u007f]/g,
          (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`,
        );
        const decoded = new TextDecoder().decode(
          new TextEncoder().encode(replaced),
        );
        const attempt = (value: string) => {
          try {
            localStorage.setItem(key, value);
            return "書けた";
          } catch (error) {
            return error instanceof DOMException ? error.name : String(error);
          }
        };
        return `置き換えただけ${attempt(replaced)} 作り直し${attempt(decoded)}`;
      }, releaseKey("auditLogs"));
  log(browserName, [
    `上限${limit} データの文字数${size.characters} ${failed ? `入らない（${failed}）` : "入った"}`,
    `監査ログの書き直し ${rewrite}`,
  ]);
  await page.evaluate(() => localStorage.clear());
  // 上限の想定が入らないブラウザは、上限の8割に収まる量を目安に示す（docs/references/data-volume.md）
  expect(failed).toBeUndefined();
});

test("AC-K26 上限の想定 30人で3か月のデータで、打刻、月の集計、承認の一覧、CSVの時間を測り、どれも3秒以内に終わる（QA-01、K-19）", async ({
  page,
  browserName,
}) => {
  test.setTimeout(300_000);
  // 緩い上限。これを超えるほど遅い時だけ落ちる
  const limit = { timeout: 60_000 };
  const data = await upperLimitData();
  const last = `試験 ${String(count).padStart(4, "0")}`;
  await at(page, "2026-11-30T21:00");
  await page.goto("./app/");
  expect(await store(page, data)).toBeUndefined();
  // 1つずつすぐにログに出す。途中で落ちても、それまでの時間が残る
  // 3秒を超えた操作は最後にまとめて落とす。CI で一番遅い操作は約1.2秒（docs/references/data-volume.md）
  const slow: string[] = [];
  const measure = async (label: string, work: () => Promise<unknown>) => {
    const start = Date.now();
    await work();
    const elapsed = Date.now() - start;
    log(browserName, [`${label} ${elapsed}ms`]);
    if (elapsed > 3_000) slow.push(`${label} ${elapsed}ms`);
  };

  await measure("開く", async () => {
    await page.reload();
    await expect(page.getByRole("button", { name: "ログイン" })).toBeVisible(
      limit,
    );
  });
  await measure("管理者がログインする", () =>
    login(page, volumeAdminId, volumePassword),
  );
  await measure("勤務表（月の集計）を開く", async () => {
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
      page.getByRole("table", { name: /^2026-11の、.+（\d+人）の締めの段階$/ }),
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
  await measure("給与向けのCSVを書き出す", async () => {
    const download = page.waitForEvent("download", limit);
    await page.getByRole("button", { name: "給与向けのCSVを書き出す" }).click();
    // 11月はまだ締めていないので、未確定であることを確かめてから書き出す（AC-G08）
    await page.getByRole("button", { name: "未確定のまま書き出す" }).click();
    await download;
  });
  // 監査ログは今月の分を出して開く。3か月分は開始日を変えて出す
  // ログインと、未確定のまま書き出した分（AC-G08）の監査ログが2件増える
  const all = `${(data.auditLogs as unknown[]).length + 2}件`;
  await measure("監査ログを開く（今月）", async () => {
    await openTab(page, "監査ログ");
    await expect(page.getByText(/^\d+件$/)).toBeVisible(limit);
  });
  await measure(
    `監査ログを3か月分にする（${all}、表は500件まで）`,
    async () => {
      await page.getByLabel("開始日").fill("2026-09-01");
      await expect(page.getByText(all, { exact: true })).toBeVisible(limit);
    },
  );
  await measure("監査ログをCSVで書き出す", async () => {
    const download = page.waitForEvent("download", limit);
    await page.getByRole("button", { name: "監査ログをCSVで書き出す" }).click();
    await download;
  });
  await measure("打刻の画面に戻る", async () => {
    await openTab(page, "打刻");
    await expect(
      page.getByRole("button", { name: "出勤", exact: true }),
    ).toBeVisible(limit);
  });
  await at(page, "2026-12-01T09:00");
  await measure("管理者が打刻する", async () => {
    await page.getByRole("button", { name: "出勤", exact: true }).click();
    await expect(
      page.getByRole("list", { name: "今日の打刻" }).getByText("出勤"),
    ).toBeVisible(limit);
  });

  // 上長（部下9人）が、承認待ちの申請と月の確定を承認する
  await page.getByRole("button", { name: "ログアウト" }).click();
  await measure("上長がログインする", () =>
    login(page, "V0002", volumePassword),
  );
  const requests = page.getByRole("list", { name: "承認待ちの申請" });
  await measure("承認の一覧を開く（申請9件、月の確定9件）", async () => {
    await openTab(page, "承認");
    await expect(requests.getByRole("listitem")).toHaveCount(9, limit);
    await expect(
      page
        .getByRole("list", { name: "承認待ちの月の確定" })
        .getByRole("listitem"),
    ).toHaveCount(9, limit);
  });
  await measure("申請を1件承認する", async () => {
    await requests.getByRole("button", { name: "承認する" }).first().click();
    await page.getByRole("button", { name: "承認を確定する" }).click();
    await expect(requests.getByRole("listitem")).toHaveCount(8, limit);
  });

  // 従業員が打刻する（K-01）
  await page.getByRole("button", { name: "ログアウト" }).click();
  await measure("従業員がログインする", () =>
    login(page, `V${String(count).padStart(4, "0")}`, volumePassword),
  );
  await at(page, "2026-12-01T09:01");
  await measure("従業員が打刻する", async () => {
    await page.getByRole("button", { name: "出勤", exact: true }).click();
    await expect(
      page.getByRole("list", { name: "今日の打刻" }).getByText("出勤"),
    ).toBeVisible(limit);
  });
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(slow).toEqual([]);
});
