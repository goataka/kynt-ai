/** 表計算ソフトが式として動かす文字。値の先頭にあると、式の注入になる */
const formulaStart = /^[=+\-@\t\r]/;

/**
 * CSVの1つの値。カンマ、引用符、改行を含む時は引用符で囲む
 * 式の注入を防ぐため、式として動く文字で始まる文字列の前に ' を付ける。数の値は変えない
 */
function csvCell(value: string | number) {
  const text =
    typeof value === "string" && formulaStart.test(value)
      ? `'${value}`
      : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/**
 * 表をCSVにする。表計算ソフトで文字化けしないよう、先頭にBOMを付け、改行はCRLF
 * 暫定：文字コードはUTF-8
 */
export function toCsv(rows: readonly (readonly (string | number)[])[]) {
  const lines = rows.map((cells) => cells.map(csvCell).join(","));
  return `﻿${lines.join("\r\n")}\r\n`;
}

/**
 * CSVを表にする。先頭のBOM、引用符で囲んだ値、CRLFとLFの改行を扱う
 * 空の行は飛ばす
 */
export function parseCsv(text: string): string[][] {
  const source = text.startsWith("\uFEFF") ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (quoted) {
      if (char === '"' && source[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        cell += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[i + 1] === "\n") i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += char;
    }
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((value) => value.trim() !== ""));
}
