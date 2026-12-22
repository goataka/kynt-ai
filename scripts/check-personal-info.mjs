// 個人情報らしい文字列（メールアドレスと電話番号）がリポジトリに入っていないかを確かめる
// 使い方：node scripts/check-personal-info.mjs [ファイル...]
// ファイルを渡さない時は、git が管理する全部のファイルを確かめる
// 根拠：docs/security/README.md の「個人情報と機密情報」と「試しのデータ」
import { execFileSync } from "node:child_process";
import { execMaxBuffer } from "./exec-buffer.mjs";
import { readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** 確かめないファイル。ロックファイルは依存の情報だけを持つ */
const skippedFiles = new Set(["pnpm-lock.yaml"]);

/** 大きなファイルは確かめない。単位はバイト */
const maxFileSize = 1024 * 1024;

/** 例示のために予約された名前と、個人を指さない GitHub の名前 */
const allowedEmailDomains = [
  /(^|\.)example\.(com|net|org|jp|co\.jp|ne\.jp|or\.jp)$/,
  /\.(example|invalid|test|localhost)$/,
  /^users\.noreply\.github\.com$/,
];
const allowedEmails = new Set(["git@github.com"]);

const emailPattern =
  /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
// 日本の電話番号。市外局番から始まるハイフン区切りと、携帯電話のハイフン無し、+81 から始まるもの
const phonePatterns = [
  /(?<![\d-])0\d{1,4}-\d{1,4}-\d{3,4}(?![\d-])/g,
  /(?<!\d)0[789]0\d{8}(?!\d)/g,
  /\+81[\s-]?\d{1,4}[\s-]?\d{1,4}[\s-]?\d{3,4}(?!\d)/g,
];

/**
 * メールアドレスが例示のための名前かどうか
 * @param {string} email
 */
export function isAllowedEmail(email) {
  const lower = email.toLowerCase();
  if (allowedEmails.has(lower)) return true;
  const domain = lower.slice(lower.lastIndexOf("@") + 1);
  return allowedEmailDomains.some((pattern) => pattern.test(domain));
}

/**
 * 電話番号として桁数が合うかどうか。日本の番号は10桁か11桁
 * @param {string} text
 */
function hasPhoneDigits(text) {
  const digits = text.replace(/^\+81/, "0").replace(/\D/g, "");
  return digits.length === 10 || digits.length === 11;
}

/**
 * 文章の中の、個人情報らしい文字列を探す
 * @param {string} text
 * @returns {{ line: number; kind: "メールアドレス" | "電話番号"; match: string }[]}
 */
export function findPersonalInfo(text) {
  /** @type {{ line: number; kind: "メールアドレス" | "電話番号"; match: string }[]} */
  const findings = [];
  text.split("\n").forEach((content, index) => {
    const line = index + 1;
    for (const match of content.matchAll(emailPattern)) {
      if (!isAllowedEmail(match[0])) {
        findings.push({ line, kind: "メールアドレス", match: match[0] });
      }
    }
    for (const pattern of phonePatterns) {
      for (const match of content.matchAll(pattern)) {
        if (hasPhoneDigits(match[0])) {
          findings.push({ line, kind: "電話番号", match: match[0] });
        }
      }
    }
  });
  return findings;
}

/** @param {string[]} files */
function check(files) {
  let count = 0;
  for (const file of files) {
    if (skippedFiles.has(file.split("/").pop() ?? "")) continue;
    let stat;
    try {
      stat = statSync(file);
    } catch {
      continue;
    }
    if (!stat.isFile() || stat.size > maxFileSize) continue;
    const buffer = readFileSync(file);
    if (buffer.includes(0)) continue;
    for (const finding of findPersonalInfo(buffer.toString("utf8"))) {
      count += 1;
      // 見つけた文字列そのものはログに出さない。CIのログは公開される
      console.error(`${file}:${finding.line}: ${finding.kind}らしい文字列`);
    }
  }
  return count;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const files =
    args.length > 0
      ? args
      : execFileSync("git", ["ls-files", "-z"], {
          encoding: "utf8",
          maxBuffer: execMaxBuffer,
        })
          .split("\0")
          .filter(Boolean);
  const count = check(files);
  if (count > 0) {
    console.error(
      `個人情報らしい文字列が ${count} 件あります。架空の試しのデータでは、メールアドレスは example.com などの予約された名前にし、電話番号は入れないでください。docs/security/README.md を見てください。`,
    );
    process.exit(1);
  }
  console.log(`個人情報らしい文字列はありません（${files.length} ファイル）`);
}
