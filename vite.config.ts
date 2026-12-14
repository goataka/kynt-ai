import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { configDefaults, defineConfig } from "vitest/config";

// GitHub Pages では https://goataka.github.io/kynt-ai/ の下で配信する
// トップ（/kynt-ai/）は製品の紹介の静的なページ（public/index.html）、ログインして使う画面は /kynt-ai/app/
const pagesBasePath = "/kynt-ai/";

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

export default defineConfig({
  base: pagesBasePath,
  define: {
    __APP_VERSION__: JSON.stringify(packageVersion),
    __APP_BUILT_AT__: JSON.stringify(builtAt),
    __APP_COMMIT__: JSON.stringify(commit),
  },
  plugins: [react(), securityMeta],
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
  },
});
