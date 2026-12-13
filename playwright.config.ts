import { defineConfig, devices } from "@playwright/test";

/**
 * 画面の自動確認。実際のブラウザで、試しのデータを使って主な流れを確かめる
 * E2E_BASE_URL があればその URL（公開中の GitHub Pages など）を、無ければ手元で作った版を開く
 * ブラウザは GitHub Actions の Ubuntu に入っている Chrome を使い、ダウンロードしない
 */
const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:4173/kynt-ai/";
const usesLocalBuild = process.env.E2E_BASE_URL === undefined;

export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  retries: 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL,
    channel: "chrome",
    locale: "ja-JP",
    timezoneId: "Asia/Tokyo",
    screenshot: "on",
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "パソコン",
      use: { ...devices["Desktop Chrome"], channel: "chrome" },
      testIgnore: /mobile\.spec\.ts/,
    },
    {
      name: "スマートフォン",
      use: { ...devices["Pixel 7"], channel: "chrome" },
      testMatch: /mobile\.spec\.ts/,
    },
  ],
  ...(usesLocalBuild && {
    webServer: {
      command: "pnpm preview --port 4173 --strictPort",
      url: baseURL,
      reuseExistingServer: false,
      timeout: 60_000,
    },
  }),
});
