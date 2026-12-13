#!/usr/bin/env node
// 個人情報らしい文字列が入っていないかを確かめる
// - 引数にファイルを渡すとそのファイルだけ、無ければ git で管理しているすべてのファイルを見る
// - 見つかったら場所を示して終了コード 1 で止める（commit の前と CI で動かす）
// - 試しのデータは架空のものだけにする。例に使うメールアドレスは example.com などにする
import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";

/** 例として使ってよいメールアドレスのドメイン（RFC 2606、6761 と、公開用の noreply） */
const allowedMailDomains = [
  /(^|\.)example\.(com|net|org|jp)$/i,
  /\.(example|invalid|test|localhost)$/i,
  /^users\.noreply\.github\.com$/i,
];
const allowedMailAddresses = ["noreply@anthropic.com"];

/** 見ないファイル。依存の一覧は外部の版の情報だけで、個人の情報を含まない */
const skippedFiles = [
  /(^|\/)pnpm-lock\.yaml$/,
  /\.(png|jpe?g|gif|ico|svg|woff2?)$/i,
];

const rules = [
  {
    name: "メールアドレス",
    pattern:
      /[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})/g,
    allowed: (match, domain) =>
      allowedMailAddresses.includes(match.toLowerCase()) ||
      allowedMailDomains.some((pattern) => pattern.test(domain)),
  },
  {
    name: "電話番号",
    pattern:
      /(?<![\d-])(?:\+81[- ]?\d{1,4}[- ]?\d{1,4}[- ]?\d{4}|0\d{1,4}-\d{1,4}-\d{4}|0[789]0\d{8})(?![\d-])/g,
  },
  { name: "郵便番号", pattern: /〒\s?\d{3}-?\d{4}/g },
  {
    name: "カード番号らしい数字",
    pattern: /(?<!\d)\d{4}[- ]\d{4}[- ]\d{4}[- ]\d{4}(?!\d)/g,
  },
];

function trackedFiles() {
  return execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" })
    .split("\0")
    .filter((file) => file !== "");
}

function findingsIn(file) {
  if (skippedFiles.some((pattern) => pattern.test(file))) return [];
  let text;
  try {
    if (!statSync(file).isFile()) return [];
    text = readFileSync(file, "utf8");
  } catch {
    return [];
  }
  const findings = [];
  text.split("\n").forEach((line, index) => {
    for (const rule of rules) {
      for (const match of line.matchAll(rule.pattern)) {
        if (rule.allowed?.(match[0], match[1] ?? "")) continue;
        findings.push(`${file}:${index + 1} ${rule.name}「${match[0]}」`);
      }
    }
  });
  return findings;
}

const files = process.argv.length > 2 ? process.argv.slice(2) : trackedFiles();
const findings = files.flatMap(findingsIn);
if (findings.length > 0) {
  console.error(
    "個人情報らしい文字列が見つかりました。架空のものに置き換えてください。",
  );
  console.error("例に使うメールアドレスは example.com などにします。");
  findings.forEach((finding) => console.error(`- ${finding}`));
  process.exit(1);
}
