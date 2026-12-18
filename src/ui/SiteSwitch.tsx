// リリース版と開発版（確認用）を行き来する切り替え。画面の上の帯に置き、どちらを開いているかを示す
// オーナーの指示（2026-12-17 22:47）「リリースと開発の切り替えは面倒なので上の方に配置して。」

declare const __APP_SITE__: string | undefined;

export type Site = "release" | "preview";

export function currentSite(): Site {
  return typeof __APP_SITE__ !== "undefined" && __APP_SITE__ === "preview"
    ? "preview"
    : "release";
}

/** 画面の置き場所の先頭（例 /kynt-ai/ や /kynt-ai/preview/）から、両方の版の画面の場所を出す */
export function siteAppUrls(
  base: string,
  site: Site,
): { release: string; preview: string } {
  const releaseBase =
    site === "preview" ? base.replace(/preview\/$/, "") : base;
  return {
    release: `${releaseBase}app/`,
    preview: `${releaseBase}preview/app/`,
  };
}

export function SiteSwitch({ site = currentSite() }: { site?: Site }) {
  const urls = siteAppUrls(import.meta.env.BASE_URL, site);
  const items: { key: Site; label: string }[] = [
    { key: "release", label: "リリース版" },
    { key: "preview", label: "開発版" },
  ];
  return (
    // 画面の切り替えの nav と紛れないよう、nav ではなく group にする
    <div className="site-switch" role="group" aria-label="版の切り替え">
      {items.map((item) =>
        item.key === site ? (
          <a key={item.key} href={urls[item.key]} aria-current="page">
            {item.label}
          </a>
        ) : (
          <a key={item.key} href={urls[item.key]}>
            {item.label}
          </a>
        ),
      )}
    </div>
  );
}
