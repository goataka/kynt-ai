// 使い方の文書（docs/manual の Markdown）を、サイトの中で読めるHTMLのページにする
// 出どころ：外部の利用者 Muse の声（docs/records/feedback/2026-12-16-muse-0.1.0.md）「使い方のリンクが GitHub の文書へ飛ぶのも敷居が高い」
// ページは作る時（vite build）に、manual/〈名前〉/index.html として出す
import MarkdownIt, { type StateCore } from "markdown-it";

export type ManualPage = {
  /** ページの置き場所の名前。manual/〈name〉/ */
  readonly name: string;
  /** リポジトリの中の文書の場所 */
  readonly source: string;
};

/** サイトで読めるようにする文書。リリースの手順は開発の中の文書のため載せない */
export const manualPages: readonly ManualPage[] = [
  { name: "feature-reference", source: "docs/manual/feature-reference.md" },
  { name: "operations-guide", source: "docs/manual/operations-guide.md" },
  { name: "introduction-guide", source: "docs/manual/introduction-guide.md" },
];

const repositoryBlobUrl = "https://github.com/goataka/kynt-ai/blob/main/";

/**
 * 見出しの文から、GitHub と同じ形の目印（id）を作る。文書の中のリンク（#申請 など）をそのまま使えるようにするため
 * 小文字にし、文字、数字、空白、-、_ のほかを除き、空白を - にする
 */
export function headingSlug(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, "")
    .replace(/ /g, "-");
}

/** 文書の場所（docs/manual/ からの相対）を、たどった後のリポジトリの中の場所にする */
function resolveFromManual(path: string): string {
  const parts = ["docs", "manual"];
  for (const part of path.split("/")) {
    if (part === "..") parts.pop();
    else if (part !== "." && part !== "") parts.push(part);
  }
  return parts.join("/");
}

/**
 * 文書の中のリンクを、サイトのページから開ける先に直す
 * - サイトに載せる文書へのリンクは、そのページ（../〈名前〉/）へ
 * - それ以外のリポジトリの中の文書は、GitHub のその文書へ
 * - 外へのリンクとページの中の目印は、そのまま
 */
export function rewriteManualLink(href: string): string {
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith("#")) return href;
  const hashAt = href.indexOf("#");
  const path = hashAt < 0 ? href : href.slice(0, hashAt);
  const hash = hashAt < 0 ? "" : href.slice(hashAt);
  const target = resolveFromManual(path);
  const page = manualPages.find((p) => p.source === target);
  if (page) return `../${page.name}/${hash}`;
  return `${repositoryBlobUrl}${target}${hash}`;
}

function addIdsAndLinks(state: StateCore): void {
  const used = new Map<string, number>();
  state.tokens.forEach((token, index) => {
    if (token.type === "heading_open") {
      const text = state.tokens[index + 1]?.content ?? "";
      const base = headingSlug(text);
      const count = used.get(base) ?? 0;
      used.set(base, count + 1);
      token.attrSet("id", count === 0 ? base : `${base}-${count}`);
    }
    token.children?.forEach((child) => {
      if (child.type !== "link_open") return;
      const href = child.attrGet("href");
      if (href !== null) child.attrSet("href", rewriteManualLink(href));
    });
  });
}

/** 文書の Markdown を、ページの本文のHTMLにする。文書の中のHTMLは文字として出す */
export function renderManualBody(markdown: string): string {
  const md = new MarkdownIt({
    html: false,
    linkify: false,
    typographer: false,
  });
  md.core.ruler.push("kynt_ids_and_links", addIdsAndLinks);
  // 幅の広い表は横に送れるようにし、キーボードでも送れるよう枠に焦点が当たるようにする（WCAG 2.1.1）
  md.renderer.rules.table_open = () =>
    '<div class="table-scroll" tabindex="0" role="region" aria-label="表">\n<table>\n';
  md.renderer.rules.table_close = () => "</table>\n</div>\n";
  return md.render(markdown);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** 文書の最初の見出し（# 〜）を、ページの題にする */
export function manualTitle(markdown: string): string {
  const match = markdown.match(/^# (.+)$/m);
  return match?.[1]?.trim() ?? "使い方";
}

/**
 * 使い方のページを1枚のHTMLにする。紹介ページと同じく、CSP と noindex を付ける
 * 置き場所は manual/〈名前〉/index.html なので、ほかのページへは ../../ から辿る
 */
export function renderManualPage(
  page: ManualPage,
  markdown: string,
  contentSecurityPolicy: string,
): string {
  const title = escapeHtml(manualTitle(markdown));
  const sourceUrl = escapeHtml(`${repositoryBlobUrl}${page.source}`);
  return `<!doctype html>
<html lang="ja">
  <head>
    <meta http-equiv="Content-Security-Policy" content="${escapeHtml(contentSecurityPolicy)}" />
    <meta name="referrer" content="no-referrer" />
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="robots" content="noindex, nofollow" />
    <title>${title} | kynt-ai（キンタイ）</title>
    <link rel="stylesheet" href="../manual.css" />
  </head>
  <body>
    <header class="manual-header">
      <nav aria-label="サイトの中の移動">
        <a href="../../app/">使う画面へ</a>
        <a href="../../">紹介ページ</a>
        <a href="../feature-reference/">機能リファレンス</a>
        <a href="../operations-guide/">運用の手引き</a>
        <a href="../introduction-guide/">導入の手引き</a>
      </nav>
    </header>
    <main class="manual">
${renderManualBody(markdown)}
    </main>
    <footer class="manual-footer">
      <p>この文書の元は、<a href="${sourceUrl}">GitHub のリポジトリの文書</a>です。</p>
    </footer>
  </body>
</html>
`;
}
