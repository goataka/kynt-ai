/**
 * どの公開先のために作るか。vite.config.ts が作る時に使う
 * - release：利用者向けの公開版。https://goataka.github.io/kynt-ai/
 * - preview：リリース前の内容を確かめる確認用の版。https://goataka.github.io/kynt-ai/preview/
 * 確認用は、保存のキーの接頭辞を公開版と分け（src/data/local-storage/browser-storage.ts）、画面と紹介ページの上に帯を出す
 * 動きと手順は docs/manual/release-procedure.md の「確認用の場所」
 */

export type Site = "release" | "preview";

/** 作る時の環境変数 KYNT_SITE を読む。空なら公開版。知らない値は、取り違えて作らないように止める */
export function siteOf(value: string | undefined): Site {
  if (value === undefined || value === "" || value === "release") {
    return "release";
  }
  if (value === "preview") return "preview";
  throw new Error(`KYNT_SITE は release か preview にする（今は ${value}）`);
}

/** GitHub Pages の上の置き場所 */
export function basePathOf(site: Site): string {
  return site === "preview" ? "/kynt-ai/preview/" : "/kynt-ai/";
}

/** 確認用の帯の目印。作った版が確認用かを、公開の仕組みもこの目印で確かめる */
export const previewBannerClass = "kynt-preview-banner";

/** 帯の見た目。CSP で style 属性を使えないため、別のファイルにする */
export const previewBannerCssFile = "preview-banner.css";

export const previewBannerCss = `.${previewBannerClass} {
  margin: 0;
  padding: 0.5rem 1rem;
  background: #ffd84d;
  color: #1a1a1a;
  border-bottom: 2px solid #1a1a1a;
  font-size: 0.9rem;
  line-height: 1.5;
}
.${previewBannerClass} p {
  margin: 0;
  max-width: 72rem;
}
`;

/** 帯の文。ほかの記号が混ざらないよう、短い目印は英数字だけを通す */
export function previewBannerHtml(commit: string): string {
  const version = commit.replace(/[^0-9A-Za-z]/g, "") || "不明";
  return (
    `<div class="${previewBannerClass}" role="note" aria-label="確認用の版">` +
    `<p><strong>確認用の版です。</strong>リリース前の内容で、利用者向けの版とはデータを分けています。` +
    `仕事のデータは入れず、プライベートウィンドウで開いてください。版 ${version}</p></div>`
  );
}

/**
 * HTML に帯と帯の見た目を差し込む。既に差し込んだものは、そのまま返す
 * 帯は body の最初に置き、画面の React の外にする。画面が不具合で出せない時も帯は残る
 */
export function injectPreviewBanner(
  html: string,
  options: Readonly<{ commit: string; basePath: string }>,
): string {
  if (html.includes(`class="${previewBannerClass}"`)) return html;
  if (!/<body[^>]*>/i.test(html) || !/<\/head>/i.test(html)) {
    throw new Error("帯を差し込む head と body が見つからない");
  }
  const link = `<link rel="stylesheet" href="${options.basePath}${previewBannerCssFile}" />`;
  return markPreviewCurrent(html)
    .replace(/<\/head>/i, `${link}\n  </head>`)
    .replace(
      /<body[^>]*>/i,
      (body) => `${body}\n    ${previewBannerHtml(options.commit)}`,
    );
}

/**
 * 紹介ページの上の「リリース版」「開発版」の切り替えで、今開いている版の印を開発版に付け替える
 * ページは公開版の印（リリース版が今の版）で書き、確認用の版を作る時だけ付け替える
 */
export function markPreviewCurrent(html: string): string {
  return html
    .replace(/data-site="release" aria-current="page"/g, 'data-site="release"')
    .replace(
      /data-site="preview"(?! aria-current)/g,
      'data-site="preview" aria-current="page"',
    );
}
