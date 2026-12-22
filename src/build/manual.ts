// 使い方の文書（docs/manual の Markdown）を、サイトの中で読めるHTMLのページにする
// 出どころ：外部の利用者 Muse の声（docs/records/feedback/2026-12-16-muse-0.1.0.md）「使い方のリンクが GitHub の文書へ飛ぶのも敷居が高い」
// ページは作る時（vite build）に、manual/〈名前〉/index.html として出す
import MarkdownIt, { type StateCore } from "markdown-it";

export type ManualPage = {
  /** ページの置き場所の名前。manual/〈name〉/ */
  readonly name: string;
  /** リポジトリの中の文書の場所 */
  readonly source: string;
  /** 開発の文書をそのまま載せたページに、本文の前に出す断り */
  readonly note?: string;
};

/** 開発の文書をそのまま載せたページの断り。リンクの無い記録の番号や文書の名前が、開けない理由を書く */
const developmentNote =
  "この文書は、開発で使う文書をそのまま載せたものです。文の中の記録の番号（0045 など）、PRの番号、リンクの無い文書の名前は、開発の中の記録を指していて、このサイトでは開けません。";

/**
 * サイトで読めるようにする文書。リリースの手順は開発の中の文書のため載せない
 * 機能や製品の紹介は、リポジトリへリンクせずサイトで完結させる（オーナーの指示 2026-12-22 22:46）。
 * そのため、紹介と使い方から読ませるリリースノート、法令の対応表、利用者像と課題、受け入れ基準もサイトに載せる
 */
export const manualPages: readonly ManualPage[] = [
  { name: "feature-reference", source: "docs/manual/feature-reference.md" },
  { name: "operations-guide", source: "docs/manual/operations-guide.md" },
  { name: "introduction-guide", source: "docs/manual/introduction-guide.md" },
  {
    name: "release-notes",
    source: "docs/release-notes.md",
    note: developmentNote,
  },
  {
    name: "legal-matrix",
    source: "docs/compliance/legal-matrix.md",
    note: developmentNote,
  },
  {
    name: "personas",
    source: "docs/requirements/personas.md",
    note: developmentNote,
  },
  {
    name: "acceptance-criteria",
    source: "docs/requirements/acceptance-criteria.md",
    note: developmentNote,
  },
];

const repositoryUrl = "https://github.com/goataka/kynt-ai";

/** 不具合と要望の窓口（Discussions）は紹介ではないため、リポジトリの中でもリンクを残す */
export function isRepositoryLink(href: string): boolean {
  if (!href.startsWith(repositoryUrl)) return false;
  const rest = href.slice(repositoryUrl.length);
  if (rest !== "" && !/^[/?#]/.test(rest)) return false;
  return !rest.startsWith("/discussions");
}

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

/** 文書の場所（リンクを書いた文書からの相対）を、たどった後のリポジトリの中の場所にする */
function resolveFrom(source: string, path: string): string {
  const parts = source.split("/").slice(0, -1);
  for (const part of path.split("/")) {
    if (part === "..") parts.pop();
    else if (part !== "." && part !== "") parts.push(part);
  }
  return parts.join("/");
}

/**
 * 文書の中のリンクを、サイトのページから開ける先に直す
 * - サイトに載せる文書へのリンクは、そのページ（../〈名前〉/）へ
 * - それ以外のリポジトリの中の文書とリポジトリへのリンクは、リンクを外して文字だけにする（undefined）
 * - 窓口（Discussions）、外へのリンク、ページの中の目印は、そのまま
 */
export function rewriteManualLink(
  href: string,
  source = "docs/manual/feature-reference.md",
): string | undefined {
  if (isRepositoryLink(href)) return undefined;
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith("#")) return href;
  const hashAt = href.indexOf("#");
  const path = hashAt < 0 ? href : href.slice(0, hashAt);
  const hash = hashAt < 0 ? "" : href.slice(hashAt);
  const target = resolveFrom(source, path);
  const page = manualPages.find((p) => p.source === target);
  return page ? `../${page.name}/${hash}` : undefined;
}

function addIdsAndLinks(state: StateCore, source: string): void {
  const used = new Map<string, number>();
  state.tokens.forEach((token, index) => {
    if (token.type === "heading_open") {
      const text = state.tokens[index + 1]?.content ?? "";
      const base = headingSlug(text);
      const count = used.get(base) ?? 0;
      used.set(base, count + 1);
      token.attrSet("id", count === 0 ? base : `${base}-${count}`);
    }
    // リンクを外すものは、開きと閉じを中身の無い文字にして、リンクの文字だけを残す
    const unlinked: number[] = [];
    token.children?.forEach((child) => {
      if (child.type === "link_open") {
        const href = child.attrGet("href");
        const rewritten =
          href === null ? undefined : rewriteManualLink(href, source);
        if (rewritten === undefined) {
          unlinked.push(child.level);
          child.type = "text";
          child.tag = "";
          child.nesting = 0;
          child.content = "";
          child.attrs = null;
        } else child.attrSet("href", rewritten);
      } else if (
        child.type === "link_close" &&
        unlinked.at(-1) === child.level
      ) {
        unlinked.pop();
        child.type = "text";
        child.tag = "";
        child.nesting = 0;
        child.content = "";
      }
    });
  });
}

/** 文書の Markdown を、ページの本文のHTMLにする。文書の中のHTMLは文字として出す */
export function renderManualBody(
  markdown: string,
  source = "docs/manual/feature-reference.md",
): string {
  const md = new MarkdownIt({
    html: false,
    linkify: false,
    typographer: false,
  });
  md.core.ruler.push("kynt_ids_and_links", (state) =>
    addIdsAndLinks(state, source),
  );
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
        <a href="../release-notes/">リリースノート</a>
        <a href="../legal-matrix/">法令の対応表</a>
      </nav>
    </header>
    <main class="manual">
${page.note === undefined ? "" : `<p class="manual-note">${escapeHtml(page.note)}</p>\n`}${renderManualBody(markdown, page.source)}
    </main>
  </body>
</html>
`;
}
