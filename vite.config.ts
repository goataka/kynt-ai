import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { configDefaults, defineConfig } from "vitest/config";
import {
  basePathOf,
  injectPreviewBanner,
  previewBannerCss,
  previewBannerCssFile,
  siteOf,
} from "./src/build/site.ts";
import { manualPages, renderManualPage } from "./src/build/manual.ts";

// どの公開先のために作るか。KYNT_SITE=preview で確認用の版を作る（pnpm build:preview）。根拠は src/build/site.ts
const site = siteOf(process.env.KYNT_SITE);

// GitHub Pages では https://goataka.github.io/kynt-ai/ の下で配信する
// トップ（/kynt-ai/）は製品の紹介の静的なページ（public/index.html）、ログインして使う画面は /kynt-ai/app/
// 確認用の版は /kynt-ai/preview/ の下に、同じ形で置く
const pagesBasePath = basePathOf(site);

// 公開する画面に付ける Content Security Policy。外部への送信と外部の読み込みを、ブラウザに止めさせる
// GitHub Pages はヘッダーを変えられないため meta で付ける。開発用の起動は差し込みのスクリプトを使うので、ビルドだけに付ける
// 根拠：docs/security/README.md の「公開の実証版の運用」
const contentSecurityPolicy = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'none'",
  "manifest-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "object-src 'none'",
].join("; ");

const securityMeta = {
  name: "kynt-ai-security-meta",
  apply: "build" as const,
  transformIndexHtml() {
    return [
      {
        tag: "meta",
        attrs: {
          "http-equiv": "Content-Security-Policy",
          content: contentSecurityPolicy,
        },
        injectTo: "head-prepend" as const,
      },
      {
        tag: "meta",
        attrs: { name: "referrer", content: "no-referrer" },
        injectTo: "head-prepend" as const,
      },
    ];
  },
};

// 使い方の文書（docs/manual）を、サイトの中のページ manual/〈名前〉/ として出す。根拠は src/build/manual.ts
const manualPagesPlugin: Plugin = {
  name: "kynt-ai-manual-pages",
  apply: "build",
  generateBundle() {
    manualPages.forEach((page) => {
      this.emitFile({
        type: "asset",
        fileName: `manual/${page.name}/index.html`,
        source: renderManualPage(
          page,
          readFileSync(new URL(page.source, import.meta.url), "utf8"),
          contentSecurityPolicy,
        ),
      });
    });
  },
};

// 画面のいちばん下に出す版。付け方は docs/release-notes.md の「版の付け方」
// 版は package.json の version、作った日は日本の日付、目印は GitHub Actions のコミット（手元で作った時は「手元」）
const packageVersion = (
  JSON.parse(
    readFileSync(new URL("package.json", import.meta.url), "utf8"),
  ) as { version: string }
).version;
const builtAt = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Tokyo",
}).format(new Date());
const commit = process.env.GITHUB_SHA?.slice(0, 7) ?? "手元";

/** 作ったHTMLのファイルを、下のディレクトリも含めて並べる */
function htmlFilesIn(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return htmlFilesIn(path);
    return entry.name.endsWith(".html") ? [path] : [];
  });
}

// 確認用の版だけ、画面と紹介ページの上に「確認用の版です」の帯と版を出す
// 画面（app/index.html）は作る時に、紹介ページ（public/ をそのまま写したもの）は作り終えた後に差し込む
let outDir = "dist";
const previewBanner: Plugin = {
  name: "kynt-ai-preview-banner",
  apply: () => site === "preview",
  configResolved(config) {
    outDir = resolve(config.root, config.build.outDir);
  },
  transformIndexHtml: (html) =>
    injectPreviewBanner(html, { commit, basePath: pagesBasePath }),
  closeBundle() {
    writeFileSync(join(outDir, previewBannerCssFile), previewBannerCss);
    htmlFilesIn(outDir).forEach((file) => {
      const html = readFileSync(file, "utf8");
      writeFileSync(
        file,
        injectPreviewBanner(html, { commit, basePath: pagesBasePath }),
      );
    });
  },
};

export default defineConfig({
  base: pagesBasePath,
  define: {
    __APP_VERSION__: JSON.stringify(packageVersion),
    __APP_BUILT_AT__: JSON.stringify(builtAt),
    __APP_COMMIT__: JSON.stringify(commit),
    __APP_SITE__: JSON.stringify(site),
  },
  plugins: [react(), securityMeta, manualPagesPlugin, previewBanner],
  build: {
    rollupOptions: {
      input: {
        app: fileURLToPath(new URL("app/index.html", import.meta.url)),
      },
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    // 画面の自動確認（e2e）は Playwright で動かす
    exclude: [...configDefaults.exclude, "e2e/**"],
    // 画面を通すテストは CI で1件4〜5秒かかるものがあり、既定の5秒では揺れて落ちる（D-030）
    testTimeout: 20000,
  },
});
