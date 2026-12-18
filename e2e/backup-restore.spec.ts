import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { at, login, openTab, openWithTestData, punch } from "./helpers";

/**
 * バックアップと復元。書き出し、消去、読み込みで元に戻ることと、壊れたファイルや古い版のファイルを読み込んだ時の扱い。QA-02
 * 読み込みの前の確かめは、画面の中の「読み込んで置き換える」で答える。ブラウザの確かめの窓は使わない（D-022）
 */

type Backup = Readonly<{
  schemaVersion: number;
  collections: Readonly<Record<string, readonly unknown[]>>;
}>;

/** 保存してある集まりを、キーから版の接頭辞を外した名前で読む */
async function storedCollections(page: Page) {
  return page.evaluate(() =>
    Object.fromEntries(
      Object.keys(localStorage)
        .filter((key) => key.startsWith("kynt-ai:v3:"))
        .map((key) => [
          key.replace("kynt-ai:v3:", ""),
          JSON.parse(localStorage.getItem(key) ?? "null") as unknown,
        ]),
    ),
  ) as Promise<Record<string, readonly unknown[]>>;
}

const idsOf = (items: readonly unknown[]) =>
  items.map((item) => (item as Readonly<{ id: string }>).id);

/** 試しのデータで始め、E001 が打刻してから、データ管理で書き出す */
async function exportAfterPunch(page: Page) {
  await at(page, "2026-12-01T09:00");
  await openWithTestData(page);
  await login(page, "E001");
  await punch(page, "2026-12-01T09:00", "出勤");
  await openTab(page, "データ管理");
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "JSONで書き出す" }).click();
  const path = await (await downloading).path();
  const backup = JSON.parse(await readFile(path, "utf8")) as Backup;
  return { path, backup };
}

async function importFile(
  page: Page,
  name: string,
  content: string | Readonly<Record<string, unknown>>,
) {
  await page.getByLabel(/JSONを読み込む/).setInputFiles({
    name,
    mimeType: "application/json",
    buffer: Buffer.from(
      typeof content === "string" ? content : JSON.stringify(content),
    ),
  });
  await confirmImport(page);
}

/** 置き換える前の確かめに、画面の中で答える（AC-K59、D-022） */
async function confirmImport(page: Page) {
  await page.getByRole("button", { name: "読み込んで置き換える" }).click();
}

test(
  "AC-K02 書き出して、ブラウザのデータを消し、空で始めてから読み込むと、元のデータに戻る（QA-02）",
  { tag: ["@UC-15", "@P-08"] },
  async ({ page }) => {
    const { path, backup } = await exportAfterPunch(page);

    // ブラウザのデータが消えた時（Safari の7日の消去など）を、保存を消して開き直すことで作る
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.getByLabel("会社の名前（必須）").fill("サンプル商事株式会社");
    await page.getByLabel("管理者の番号（必須）", { exact: true }).fill("A001");
    await page
      .getByLabel("管理者の氏名（必須）", { exact: true })
      .fill("試験 管理者");
    await page.getByLabel(/管理者のパスワード/).fill("e2e-admin-pass");
    await page.getByRole("button", { name: "登録して始める" }).click();
    await expect(page.getByRole("heading", { name: "はじめに" })).toBeHidden();
    await login(page, "A001", "e2e-admin-pass");
    await openTab(page, "データ管理");
    const beforeImport = await storedCollections(page);
    await page.getByLabel(/JSONを読み込む/).setInputFiles(path);
    await confirmImport(page);
    // 読み込んだデータに A001 はいないので、ログインの画面に戻る
    await expect(page.getByRole("heading", { name: "ログイン" })).toBeVisible();

    const restored = await storedCollections(page);
    for (const [name, items] of Object.entries(backup.collections)) {
      if (name === "auditLogs") continue;
      expect(restored[name], name).toEqual(items);
    }
    // 監査ログは置き換えず、空で始めた後の記録を残したまま、書き出した分を後ろに足し、読み込みも残す（AC-I03）
    const logs = restored.auditLogs ?? [];
    expect(idsOf(logs).slice(0, beforeImport.auditLogs?.length)).toEqual(
      idsOf(beforeImport.auditLogs ?? []),
    );
    expect(idsOf(logs)).toEqual(
      expect.arrayContaining(idsOf(backup.collections.auditLogs ?? [])),
    );
    expect(
      logs.some(
        (log) => (log as Readonly<{ action: string }>).action === "data.import",
      ),
    ).toBe(true);

    // 書き出す前の打刻も戻っている
    await login(page, "E001");
    await expect(
      page.getByRole("list", { name: "今日の打刻" }).getByText("出勤"),
    ).toBeVisible();
  },
);

test(
  "AC-K12 JSONとして読めないファイルと、形の崩れたファイルは読み込まず、日本語で理由を出し、今のデータを残す（QA-02、AC-K24）",
  { tag: ["@UC-15", "@P-08"] },
  async ({ page }) => {
    const { backup } = await exportAfterPunch(page);
    const before = await storedCollections(page);

    // 途中で切れたファイル
    const json = JSON.stringify(backup);
    await importFile(page, "cut.json", json.slice(0, json.length / 2));
    await expect(page.getByRole("alert")).toContainText(
      "kynt-ai で書き出したJSONではありません。",
    );
    expect(await storedCollections(page)).toEqual(before);

    // JSONとしては読めるが、打刻の1件が崩れたファイル
    const punches = backup.collections.punches ?? [];
    await importFile(page, "broken.json", {
      ...backup,
      collections: { ...backup.collections, punches: [...punches, 42] },
    });
    await expect(page.getByRole("alert")).toContainText(
      `JSONの打刻の${punches.length + 1}件目の形が崩れているため、読み込みませんでした。今のデータは変わっていません。`,
    );
    expect(await storedCollections(page)).toEqual(before);

    // 足りない集まりがあるファイル
    const { requests: _requests, ...missing } = backup.collections;
    await importFile(page, "missing.json", {
      ...backup,
      collections: missing,
    });
    await expect(page.getByRole("alert")).toContainText(
      "JSONに足りないデータがあります。",
    );
    expect(await storedCollections(page)).toEqual(before);
  },
);

test("AC-K05 前の版で書き出したファイルは移して読み込み、今より新しい版のファイルは読み込まない（QA-02）", async ({
  page,
}) => {
  const { backup } = await exportAfterPunch(page);
  const before = await storedCollections(page);

  await importFile(page, "newer.json", { ...backup, schemaVersion: 99 });
  await expect(page.getByRole("alert")).toContainText(
    "版 99 の形は読めません。",
  );
  expect(await storedCollections(page)).toEqual(before);

  // 版1には、月の合計と月の締めの集まりが無い
  const {
    monthlyRecords: _records,
    monthlyCloses: _closes,
    ...older
  } = backup.collections;
  await importFile(page, "v1.json", {
    ...backup,
    schemaVersion: 1,
    collections: older,
  });
  await expect(page.getByRole("alert")).toBeHidden();
  const restored = await storedCollections(page);
  expect(restored.employees).toEqual(backup.collections.employees);
  expect(restored.punches).toEqual(backup.collections.punches);
  expect(restored.monthlyRecords).toEqual([]);
  expect(restored.monthlyCloses).toEqual([]);
});

test(
  "AC-K59 AC-K35 ブラウザの確かめの窓に頼らず、試しのデータを消して自社の登録の画面に進める（D-022）",
  { tag: ["@UC-15"] },
  async ({ page }) => {
    // Playwright はブラウザの確かめの窓を自動で閉じる。窓に頼る作りだと、ここで何も起きない
    await at(page, "2026-12-01T09:00");
    await openWithTestData(page);
    await login(page, "E001");
    await openTab(page, "データ管理");
    await page
      .getByRole("button", { name: "データを消して自社で始める" })
      .click();
    await page.getByRole("button", { name: "消して自社で始める" }).click();

    await expect(
      page.getByRole("button", { name: "登録して始める" }),
    ).toBeVisible();
  },
);
