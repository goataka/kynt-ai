import react from "@vitejs/plugin-react";
import { configDefaults, defineConfig } from "vitest/config";

// GitHub Pages では https://goataka.github.io/kynt-ai/ の下で配信する
const pagesBasePath = "/kynt-ai/";

export default defineConfig({
  base: pagesBasePath,
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    // 画面の自動確認（e2e）は Playwright で動かす
    exclude: [...configDefaults.exclude, "e2e/**"],
  },
});
