// 版を付ける時に、毎回同じ所を直す（リリース前の手順の RP-03）
// 使い方：node scripts/release-version.mjs 0.11.0 要約のファイル
//   直す所：package.json の版、リリースノートの新しい節と目次、リリース情報のページの版と見出し、PRごとの追記の集約、締めた月の集計の控え
// AIが書くのは、要約のファイルの4つの節だけ。`## 中身`（リリースノートの中身の文）、`## 知らせ`（使う人への知らせの箇条書き）、
//   `## 版の説明`（リリース情報のページの版の一覧の文）、`## 楽になること`（同じページの今の版の説明の文）
// 出どころ：オーナーの指示（2026-12-29 19:46）「リリースノートの作成など決まった作業に関しては決定論的な処理にできる限り寄せるようにしてください。」
import { execFileSync } from "node:child_process";
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { assemble, escapeHtml } from "./changes.mjs";
import { execMaxBuffer } from "./exec-buffer.mjs";
import { editionOf, replaceOnce } from "./release-published.mjs";

const parts = ["中身", "知らせ", "版の説明", "楽になること"];

/** 要約のファイルを、節ごとの文に分ける。足りない節や空の節があれば止める */
export function parseSummary(text) {
  const summary = {};
  for (const block of text.split(/^## /m).slice(1)) {
    const [name, ...lines] = block.split("\n");
    summary[name.trim()] = lines.join("\n").trim();
  }
  const missing = parts.filter((name) => !summary[name]);
  if (missing.length > 0)
    throw new Error(`要約に足りない節があります：${missing.join("、")}`);
  if (summary.知らせ.split("\n").some((line) => !line.startsWith("- ")))
    throw new Error("要約の「知らせ」は、1行ずつ「- 」で始めます");
  // 前の版へのリンクは道具が付ける。要約にもあると、同じリンクが2つ並ぶ
  if (summary.中身.startsWith("["))
    throw new Error(
      "要約の「中身」は、前の版へのリンクを書かず、「上長の承認の直しを足しました」のように始めます",
    );
  for (const name of ["中身", "版の説明", "楽になること"])
    if (summary[name].includes("\n"))
      throw new Error(`要約の「${name}」は、1つの段落で書きます`);
  return summary;
}

/** 次の版か。真ん中の数を1つ上げるか、最後の数を1つ上げるかのどちらか */
export function isNextVersion(current, next) {
  const [a, b, c] = current.split(".").map(Number);
  return next === `${a}.${b + 1}.0` || next === `${a}.${b}.${c + 1}`;
}

/** リリースノートに、新しい版の節と目次を足す。変えたことの行は、この後で追記から集める */
export function notesWithVersion(notes, { version, summary }) {
  const n = editionOf(version);
  const name = `実証版 第${n}版`;
  const before = `実証版 第${n - 1}版`;
  const link = (title) => `[${title}](#${title.replaceAll(" ", "-")})`;
  if (notes.includes(`\n## ${name}\n`))
    throw new Error(`リリースノートに「${name}」の節がもうあります`);
  const withContents = replaceOnce(
    notes,
    `- ${link(before)}\n`,
    `- ${link(name)}\n- ${link(before)}\n`,
    "リリースノートの目次",
  );
  return replaceOnce(
    withContents,
    `\n## ${before}\n`,
    [
      "",
      `## ${name}`,
      "",
      `- **版**：${version}`,
      "- **状態**：公開の判断待ち",
      `- **中身**：${link(before)}に、${summary.中身}`,
      "",
      `### 第${n}版を使う人への知らせ`,
      "",
      summary.知らせ,
      "",
      `### 第${n}版で変えたこと`,
      "",
      `## ${before}`,
      "",
    ].join("\n"),
    "リリースノート",
  );
}

/** リリース情報のページの、版の一覧、今の版の見出し、版の番号、説明の文 */
export function pageWithVersion(page, { version, previous, summary }) {
  const n = editionOf(version);
  const where = "リリース情報のページ";
  const steps = [
    [
      `<div data-release="第${n - 1}版">`,
      `<div data-release="第${n}版"><dt>第${n}版<span class="small">（公開の判断待ち）</span></dt><dd>${escapeHtml(summary.版の説明)}</dd></div>\n            <div data-release="第${n - 1}版">`,
    ],
    [
      `<h2 id="current-heading">第${n - 1}版の`,
      `<h2 id="current-heading">第${n}版の`,
    ],
    [
      `<span data-version="${previous}">${previous}</span`,
      `<span data-version="${version}">${version}</span`,
    ],
  ];
  const text = steps.reduce(
    (t, [from, to]) => replaceOnce(t, from, to, where),
    page,
  );
  const at = text.indexOf(
    '<p class="section-lead">',
    text.indexOf('id="current-heading"'),
  );
  const end = text.indexOf("</p>", at);
  if (at === -1 || end === -1)
    throw new Error(`${where}に、今の版の説明の文がありません`);
  return `${text.slice(0, at)}<p class="section-lead">${escapeHtml(summary.楽になること)}${text.slice(end)}`;
}

function main() {
  const [version, summaryFile] = process.argv.slice(2);
  if (!/^\d+\.\d+\.\d+$/.test(version ?? "") || !summaryFile) {
    console.error("使い方：node scripts/release-version.mjs 版 要約のファイル");
    process.exit(2);
  }
  const packageJson = readFileSync("package.json", "utf8");
  const { version: previous } = JSON.parse(packageJson);
  if (!isNextVersion(previous, version) || version.split(".")[2] !== "0")
    throw new Error(
      `${previous} の次の版（真ん中の数を1つ上げる）ではありません。直しだけの版は手で付けます`,
    );
  const summary = parseSummary(readFileSync(summaryFile, "utf8"));
  const notesPath = "docs/release-notes.md";
  const pagePath = "public/about/releases/index.html";
  // どちらかが止まった時に、片方だけを直した形を残さない
  const notes = notesWithVersion(readFileSync(notesPath, "utf8"), {
    version,
    summary,
  });
  const page = pageWithVersion(readFileSync(pagePath, "utf8"), {
    version,
    previous,
    summary,
  });
  writeFileSync(
    "package.json",
    replaceOnce(
      packageJson,
      `"version": "${previous}"`,
      `"version": "${version}"`,
      "package.json",
    ),
  );
  writeFileSync(notesPath, notes);
  writeFileSync(pagePath, page);
  assemble(`### 第${editionOf(version)}版で変えたこと`);

  // 締めた月の集計の控え。この版の作りで、前の版の控えと同じデータから集計を書く（D-065 の再発防止）
  const fixture = (v, kind) =>
    `src/usecases/fixtures/closed-months-${v}.${kind}.json`;
  copyFileSync(fixture(previous, "data"), fixture(version, "data"));
  execFileSync(
    "npx",
    [
      "--no",
      "--",
      "vitest",
      "run",
      "src/usecases/closed-months-compat.test.ts",
    ],
    {
      stdio: ["ignore", "ignore", "inherit"],
      maxBuffer: execMaxBuffer,
      env: { ...process.env, CLOSED_FIXTURE_WRITE: version },
    },
  );
  execFileSync(
    "npx",
    [
      "--no",
      "--",
      "prettier",
      "--write",
      notesPath,
      fixture(version, "expected"),
    ],
    {
      stdio: "ignore",
      maxBuffer: execMaxBuffer,
    },
  );
  execFileSync("node", ["scripts/check-release-info.mjs"], {
    stdio: ["ignore", "ignore", "inherit"],
    maxBuffer: execMaxBuffer,
  });
  console.log(
    `版を ${version} にしました。リリースノートの第${editionOf(version)}版を読んで確かめます`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
