// 情報セキュリティのチェックリストのうち、ファイルを見て確かめられる項目を確かめる
// 使い方：
//   node scripts/check-security.mjs workflows   … SEC-05 ワークフロー
//   node scripts/check-security.mjs dist [dir]  … SEC-07 ビルドした画面（既定は dist）
//   node scripts/check-security.mjs codeowners  … SEC-06 のうち CODEOWNERS
// 見つけたことは場所だけを出す。根拠：docs/security/checklist.md
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const shaPinned = /@[0-9a-f]{40}(\s|$)/;
// 外から来る値。PRやイベントの中身のほか、手動の実行の入力（inputs）も、動かす人が自由に書ける
const untrustedInRun = /\$\{\{\s*(github\.event\.|github\.head_ref|inputs\.)/;

/**
 * アクションのロックファイル（.github/workflows/actions.lock）から、ワークフローごとに固定済みのアクションを読む
 * コミット（sha1- と40文字）が記録された依存だけを、固定済みとする。形は gh actions-lock が書く YAML
 * @param {string} text
 * @returns {Map<string, Set<string>>} ワークフローのパス（.github/workflows/ci.yml）から、uses の値の集まり
 */
export function lockedActions(text) {
  /** @type {Map<string, string[]>} */
  const listed = new Map();
  /** @type {Set<string>} */
  const committed = new Set();
  let section = "";
  let workflow = "";
  let dependency = "";
  for (const line of text.split("\n")) {
    const top = line.match(/^(\w+):/);
    if (top) {
      section = top[1];
      continue;
    }
    const key = line.match(/^ {4}'([^']+)':/);
    if (key) {
      if (section === "workflows") {
        workflow = key[1];
        listed.set(workflow, []);
      }
      if (section === "dependencies") dependency = key[1];
      continue;
    }
    const item = line.match(/^ {8}- '([^']+)'$/);
    if (section === "workflows" && item && listed.has(workflow)) {
      listed.get(workflow)?.push(item[1]);
    }
    if (
      section === "dependencies" &&
      /^ {8}commit: 'sha1-[0-9a-f]{40}'$/.test(line)
    ) {
      committed.add(dependency);
    }
  }
  /** @type {Map<string, Set<string>>} */
  const locked = new Map();
  listed.forEach((uses, path) => {
    locked.set(path, new Set(uses.filter((use) => committed.has(use))));
  });
  return locked;
}

/**
 * ワークフローの1ファイルを確かめ、見つけたことを返す
 * アクションは、SHAで固定するか、ロックファイルで固定する（locked に入っている）
 * @param {string} name
 * @param {string} text
 * @param {Set<string>} [locked]
 * @returns {string[]}
 */
export function checkWorkflow(name, text, locked = new Set()) {
  const problems = [];
  const lines = text.split("\n");
  if (!lines.some((line) => /^permissions:/.test(line))) {
    problems.push(`${name}: 先頭に permissions が無い`);
  } else if (topLevelPermissionsWrite(lines)) {
    problems.push(`${name}: 先頭の permissions に書き込みがある`);
  }
  if (/\bpull_request_target\b/.test(text)) {
    problems.push(`${name}: pull_request_target を使っている`);
  }
  lines.forEach((line, index) => {
    const uses = line.match(/^\s*-?\s*uses:\s*(\S+)/);
    if (
      uses &&
      !uses[1].startsWith("./") &&
      !shaPinned.test(`${uses[1]} `) &&
      !locked.has(uses[1])
    ) {
      problems.push(
        `${name}:${index + 1}: アクションがSHAでもロックファイルでも固定されていない`,
      );
    }
    if (uses && uses[1].startsWith("actions/checkout@")) {
      const step = [];
      for (let i = index + 1; i < lines.length; i += 1) {
        if (/^\s*-\s/.test(lines[i]) || /^\S/.test(lines[i])) break;
        step.push(lines[i]);
      }
      if (!step.some((s) => /persist-credentials:\s*false/.test(s))) {
        problems.push(
          `${name}:${index + 1}: checkout に persist-credentials: false が無い`,
        );
      }
    }
  });
  runBlocks(lines).forEach(({ start, body }) => {
    if (untrustedInRun.test(body)) {
      problems.push(`${name}:${start}: run に外から来る値を直接書いている`);
    }
  });
  return problems;
}

/**
 * 先頭（ワークフロー全体）の permissions が書き込みを許しているか
 * 既定は読み取りだけにし、書き込みは要るジョブだけで広げる（規定の「権限」）
 * @param {string[]} lines
 */
function topLevelPermissionsWrite(lines) {
  const start = lines.findIndex((line) => /^permissions:/.test(line));
  const inline = lines[start].replace(/^permissions:\s*/, "");
  if (/write/.test(inline)) return true;
  for (let i = start + 1; i < lines.length; i += 1) {
    if (/^\S/.test(lines[i])) break;
    if (/^\s*#/.test(lines[i])) continue;
    if (/:\s*write\b/.test(lines[i])) return true;
  }
  return false;
}

/**
 * run の中身を、始まりの行の番号と一緒に取り出す
 * @param {string[]} lines
 */
function runBlocks(lines) {
  const blocks = [];
  lines.forEach((line, index) => {
    const match = line.match(/^(\s*)(-\s*)?run:\s*(.*)$/);
    if (!match) return;
    const indent = match[1].length + (match[2] ? match[2].length : 0);
    const body = [match[3]];
    for (let i = index + 1; i < lines.length; i += 1) {
      const next = lines[i];
      if (next.trim() !== "" && next.search(/\S/) <= indent) break;
      body.push(next);
    }
    blocks.push({ start: index + 1, body: body.join("\n") });
  });
  return blocks;
}

/**
 * ビルドした HTML を1つ確かめ、見つけたことを返す
 * @param {string} name
 * @param {string} html
 * @returns {string[]}
 */
export function checkHtml(name, html) {
  const problems = [];
  const csp = html.match(
    /<meta[^>]*http-equiv="Content-Security-Policy"[^>]*content="([^"]*)"/i,
  );
  const policy = csp ? csp[1].replace(/&#39;|&apos;/g, "'") : "";
  if (!policy.includes("default-src 'none'")) {
    problems.push(`${name}: CSP が無い`);
  }
  if (!/<meta[^>]*name="robots"[^>]*noindex/i.test(html)) {
    problems.push(`${name}: noindex が無い`);
  }
  const external =
    /<(script|img|iframe)[^>]*\ssrc="(https?:)?\/\/|<link[^>]*rel="(stylesheet|preload|modulepreload)"[^>]*href="(https?:)?\/\//i;
  if (external.test(html)) {
    problems.push(`${name}: 外部のスクリプトや読み込みがある`);
  }
  return problems;
}

/**
 * CODEOWNERS に、オーナーの承認が要る場所が残っているかを確かめる
 * @param {string} text
 */
export function checkCodeowners(text) {
  const required = ["/docs/records/decisions/", "/.github/CODEOWNERS"];
  return required
    .filter(
      (path) =>
        !text
          .split("\n")
          .some((line) => line.startsWith(`${path} `) && line.includes("@")),
    )
    .map((path) => `CODEOWNERS: ${path} の承認者が無い`);
}

/** 枠の中で開かれた時に操作の画面を出さない守りの文。画面の JS に入っているかで、守りが外れていないかを見る（D-046） */
export const frameGuardText = "ほかのページの中に埋め込まれているため";

/**
 * ビルドした画面の JS に、枠の中で開かれた時の守り（クリックジャッキングへの備え）が入っているかを確かめる
 * GitHub Pages は X-Frame-Options を出せず、meta の CSP の frame-ancestors も効かないため（IPA「安全なウェブサイトの作り方」1.9、D-046）
 * @param {string[]} scripts
 */
export function checkFrameGuard(scripts) {
  return scripts.some((text) => text.includes(frameGuardText))
    ? []
    : ["画面の JS に、枠の中で開かれた時の守りが無い"];
}

function jsFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return jsFiles(path);
    return entry.name.endsWith(".js") ? [path] : [];
  });
}

function htmlFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return htmlFiles(path);
    return entry.name.endsWith(".html") ? [path] : [];
  });
}

function main(args) {
  const [kind, target] = args;
  let problems;
  if (kind === "workflows") {
    const dir = ".github/workflows";
    const lockPath = join(dir, "actions.lock");
    const locked = existsSync(lockPath)
      ? lockedActions(readFileSync(lockPath, "utf8"))
      : new Map();
    problems = readdirSync(dir)
      .filter((file) => /\.ya?ml$/.test(file))
      .flatMap((file) =>
        checkWorkflow(
          file,
          readFileSync(join(dir, file), "utf8"),
          locked.get(`${dir}/${file}`),
        ),
      );
  } else if (kind === "dist") {
    const dir = target ?? "dist";
    if (!existsSync(dir)) {
      console.error(`${dir} がありません。先に pnpm build を走らせてください`);
      return 2;
    }
    problems = [
      ...htmlFiles(dir).flatMap((file) =>
        checkHtml(file, readFileSync(file, "utf8")),
      ),
      ...checkFrameGuard(
        jsFiles(dir).map((file) => readFileSync(file, "utf8")),
      ),
    ];
  } else if (kind === "codeowners") {
    problems = checkCodeowners(readFileSync(".github/CODEOWNERS", "utf8"));
  } else {
    console.error(
      "使い方：check-security.mjs workflows | dist [dir] | codeowners",
    );
    return 2;
  }
  if (problems.length > 0) {
    problems.forEach((problem) => console.error(problem));
    return 1;
  }
  console.log(`${kind}：規定どおりです`);
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
