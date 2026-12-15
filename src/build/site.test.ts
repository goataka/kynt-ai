import { readFileSync } from "node:fs";
import {
  basePathOf,
  injectPreviewBanner,
  previewBannerClass,
  previewBannerCss,
  previewBannerHtml,
  previewLinkClass,
  siteOf,
} from "./site";

const page = `<!doctype html>
<html lang="ja">
  <head>
    <title>t</title>
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>`;

describe("作る時の公開先", () => {
  it("AC-K30 NF-13 空か release なら公開版、preview なら確認用。知らない値では止める", () => {
    expect(siteOf(undefined)).toBe("release");
    expect(siteOf("")).toBe("release");
    expect(siteOf("release")).toBe("release");
    expect(siteOf("preview")).toBe("preview");
    expect(() => siteOf("Preview")).toThrow(/KYNT_SITE/);
  });

  it("AC-K30 NF-13 確認用は /kynt-ai/preview/ の下に置く", () => {
    expect(basePathOf("release")).toBe("/kynt-ai/");
    expect(basePathOf("preview")).toBe("/kynt-ai/preview/");
  });
});

describe("確認用の帯", () => {
  it("AC-K30 NF-13 確認用であること、データを分けていること、仕事のデータを入れずプライベートウィンドウで開くこと、版を出す", () => {
    const html = previewBannerHtml("abc1234");
    expect(html).toContain("確認用の版です。");
    expect(html).toContain("利用者向けの版とはデータを分けています");
    expect(html).toContain("仕事のデータは入れず");
    expect(html).toContain("プライベートウィンドウで開いてください");
    expect(html).toContain("版 abc1234");
  });

  it("AC-K30 NF-13 版の目印は英数字だけを通す", () => {
    expect(previewBannerHtml('<script>"x"')).toContain("版 scriptx");
    expect(previewBannerHtml("")).toContain("版 不明");
  });

  it("AC-K30 NF-13 body の最初に帯を、head に帯の見た目を差し込む。2回差し込まない", () => {
    const once = injectPreviewBanner(page, {
      commit: "abc1234",
      basePath: "/kynt-ai/preview/",
    });
    expect(once).toMatch(
      new RegExp(`<body>\\s*<div class="${previewBannerClass}"`),
    );
    expect(once).toContain(
      '<link rel="stylesheet" href="/kynt-ai/preview/preview-banner.css" />',
    );
    expect(
      injectPreviewBanner(once, {
        commit: "abc1234",
        basePath: "/kynt-ai/preview/",
      }),
    ).toBe(once);
  });

  it("AC-K30 NF-13 head や body の無いものは止める", () => {
    expect(() =>
      injectPreviewBanner("<p>x</p>", { commit: "a", basePath: "/" }),
    ).toThrow();
  });
});

describe("公開版から確認用の版へのリンク", () => {
  it("AC-K37 紹介ページに確認用の版へのリンクがあり、確認用の版の中では帯の CSS で隠す", () => {
    const top = readFileSync("public/index.html", "utf8");
    expect(top).toContain(`<p class="${previewLinkClass}">`);
    expect(top).toContain('<a href="preview/">');
    expect(previewBannerCss).toMatch(
      new RegExp(`\\.${previewLinkClass} \\{\\s*display: none;`),
    );
  });
});
