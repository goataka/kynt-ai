import { describe, expect, it } from "vitest";
import { siteAppUrls } from "./SiteSwitch";

describe("リリース版と開発版の画面の場所", () => {
  it("リリース版からは、同じ置き場所の preview の下の画面を開く", () => {
    expect(siteAppUrls("/kynt-ai/", "release")).toEqual({
      release: "/kynt-ai/app/",
      preview: "/kynt-ai/preview/app/",
    });
  });

  it("開発版からは、preview を外した置き場所の画面を開く", () => {
    expect(siteAppUrls("/kynt-ai/preview/", "preview")).toEqual({
      release: "/kynt-ai/app/",
      preview: "/kynt-ai/preview/app/",
    });
  });
});
