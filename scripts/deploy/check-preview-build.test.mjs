// @vitest-environment node
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkPreviewBuild } from "./check-preview-build.mjs";

const banner =
  '<div class="kynt-preview-banner" role="note">確認用の版です。</div>';

/** @param {Record<string, string>} files */
function site(files) {
  const dir = mkdtempSync(join(tmpdir(), "preview-"));
  Object.entries(files).forEach(([path, text]) => {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), text);
  });
  return dir;
}

const good = {
  "index.html": `<html><body>${banner}</body></html>`,
  "app/index.html": `<html><head><script type="module" src="/kynt-ai/preview/assets/app.js"></script><link rel="stylesheet" href="/kynt-ai/preview/preview-banner.css" /></head><body>${banner}</body></html>`,
  "assets/app.js": 'const prefix = "kynt-ai-preview:";',
  "preview-banner.css": ".kynt-preview-banner{}",
};

describe("確認用の版の確かめ（NF-13）", () => {
  it("確認用として作った版は通す", () => {
    expect(checkPreviewBuild(site(good))).toEqual([]);
  });

  it("公開版として作った版（置き場所と保存のキーが公開版のもの）は通さない", () => {
    const problems = checkPreviewBuild(
      site({
        "index.html": "<html><body></body></html>",
        "app/index.html":
          '<html><head><script type="module" src="/kynt-ai/assets/app.js"></script></head><body></body></html>',
        "assets/app.js": 'const prefix = "kynt-ai:";',
      }),
    );
    expect(problems).toEqual(
      expect.arrayContaining([
        "index.html: 確認用の帯が無い",
        "app/index.html: 確認用の帯が無い",
        "app/index.html: /kynt-ai/assets/app.js が確認用の置き場所の外",
        "preview-banner.css が無い",
        "assets/app.js: 公開版の保存のキーの接頭辞がある",
      ]),
    );
  });

  it("画面が無ければ通さない", () => {
    expect(checkPreviewBuild(site({ "index.html": banner }))).toEqual([
      expect.stringMatching(/app\/index.html が無い/),
    ]);
  });
});
