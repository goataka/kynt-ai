import { defineConfig, devices } from "@playwright/test";

/**
 * 画面の自動確認。実際のブラウザで、試しのデータを使って主な流れを確かめる
 * E2E_BASE_URL があればその URL（公開中の GitHub Pages など）を、無ければ手元で作った版を開く
 * ブラウザは GitHub Actions の Ubuntu に入っている Chrome を使う
 * 対応するブラウザ（NF-01）の確かめに、Firefox と Safari（WebKit）は Playwright のものを入れて、主な流れだけを通す
 */
/** Chrome 以外のブラウザで通す、主な流れと、上限の想定の量（QA-01）と、バックアップと復元（QA-02）。全部を通すと時間がかかるため */
const mainFlows =
  /(smoke|monthly-operation|upper-limit|backup-restore)\.spec\.ts/;
const mobileFlows = /mobile\.spec\.ts/;
/** PRで変わったファイルから決めた、影響するユースケースのタグ（scripts/affected-use-cases.mjs）。主な流れのほかに Firefox と Safari でも通す */
const affectedGrep = process.env.E2E_AFFECTED_GREP
  ? new RegExp(process.env.E2E_AFFECTED_GREP)
  : undefined;
const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:4173/kynt-ai/";
const usesLocalBuild = process.env.E2E_BASE_URL === undefined;

export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  retries: 0,
  // GitHub Actions の仕事の機械は4コア。Playwright の初めの値（コアの半分の2つ）だと、確かめを待つ時間が長い
  ...(process.env.CI && { workers: 4 }),
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL,
    locale: "ja-JP",
    timezoneId: "Asia/Tokyo",
    screenshot: "on",
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "パソコン",
      use: { ...devices["Desktop Chrome"], channel: "chrome" },
      testIgnore: mobileFlows,
    },
    {
      name: "スマートフォン",
      use: { ...devices["Pixel 7"], channel: "chrome" },
      testMatch: mobileFlows,
    },
    {
      name: "Firefox",
      use: { ...devices["Desktop Firefox"] },
      testMatch: mainFlows,
    },
    {
      name: "Safari",
      use: { ...devices["Desktop Safari"] },
      testMatch: mainFlows,
    },
    {
      name: "iPhone",
      use: { ...devices["iPhone 15"] },
      testMatch: mobileFlows,
    },
    ...(affectedGrep
      ? [
          {
            name: "Firefox（影響するユースケース）",
            use: { ...devices["Desktop Firefox"] },
            grep: affectedGrep,
            testIgnore: [mainFlows, mobileFlows],
          },
          {
            name: "Safari（影響するユースケース）",
            use: { ...devices["Desktop Safari"] },
            grep: affectedGrep,
            testIgnore: [mainFlows, mobileFlows],
          },
        ]
      : []),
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
